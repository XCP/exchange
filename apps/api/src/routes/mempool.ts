import { cacheControl } from "../utils/cache";
import { discard } from "../lib/net";
import { observeProtocolHeaders } from "../lib/protocol-status";
import { parseLimit } from "../utils/params";

const MEMPOOL_SNAPSHOT_TTL_SECONDS = 10;
const MEMPOOL_SNAPSHOT_CACHE_KEY = "https://api.xcpdex.com/__cache/mempool/v1";

/**
 * The unconfirmed side of the DEX, normalised and served from our own edge.
 *
 * Two reasons this exists rather than the browser calling Counterparty
 * directly, which is what useMempoolDispenses did:
 *
 * 1. A client hook that polls a third-party API runs once per OPEN TAB. At a
 *    15s interval, a thousand tabs is ~66 req/s aimed at someone else's public
 *    node, and it scales with our traffic while buying us nothing. Behind this
 *    endpoint it becomes roughly one upstream call per colo per TTL.
 * 2. Counterparty emits raw ledger events -- several per transaction, in
 *    ledger vocabulary (DEBIT, CREDIT, TRANSACTION_PARSED). The UI wants
 *    "what is in flight", one row per transaction. Doing that fold here means
 *    it is done once per TTL instead of once per tab per poll.
 *
 * The TTL is deliberately short. This is the one dataset on the site that
 * decays into a WRONG answer rather than a stale one: a dispenser someone
 * else is already draining, an order that is about to fill. Ten seconds is
 * well inside a block and still collapses the fan-out by orders of magnitude.
 *
 * Never fails loudly. A mempool read that errors must leave every caller's
 * page working -- it is an enrichment, not a dependency -- so an upstream
 * failure returns an empty set with a flag rather than a 5xx that would then
 * be retried by every tab at once.
 */

/** Ledger events worth surfacing, mapped to what a trader would call them. */
const KIND_BY_EVENT: Record<string, string> = {
  OPEN_ORDER: "order",
  ORDER_MATCH: "match",
  DISPENSE: "dispense",
  OPEN_DISPENSER: "dispenser",
  ENHANCED_SEND: "send",
  SEND: "send",
  ASSET_ISSUANCE: "issuance",
  ASSET_DESTRUCTION: "destruction",
  SWEEP: "sweep",
  DISPENSER_UPDATE: "dispenser",
};

interface MempoolEvent {
  tx_hash?: string;
  event?: string;
  timestamp?: number;
  params?: Record<string, unknown>;
}

export interface MempoolEntry {
  tx_hash: string;
  kind: string;
  event: string;
  timestamp: number | null;
  source: string | null;
  /** Present for the shapes where an asset is the point of the transaction. */
  asset: string | null;
  give_asset: string | null;
  get_asset: string | null;
  give_quantity: number | null;
  get_quantity: number | null;
  /** SEND only. */
  destination: string | null;
  /** Which dispenser is being paid (DISPENSE) or changed (DISPENSER_UPDATE). */
  dispenser_tx_hash: string | null;
  /** The seller is closing this dispenser. A refill is an update too, so the status decides. */
  dispenser_closing: boolean;
  btc_amount: number | null;
  /** Display units. Null when the asset's divisibility is unknown — see
   *  normalizeQuantities; a missing number is safer than a guessed one. */
  give_quantity_normalized: number | null;
  get_quantity_normalized: number | null;
}

/** Core's closed (10) and closing (11). A close passes through 11 for a few blocks before it takes effect. */
const CLOSING_STATUSES = new Set<unknown>([10, 11]);

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Raw base units -> display units, using each asset's own divisibility.
 *
 * This is the satoshis-vs-coins trap and it is not optional: an indivisible
 * asset's `give_quantity` of 1 means one token, while a divisible asset's 1
 * means 0.00000001. Rendering the raw number for both is how a supply loses
 * eight decimal places with nothing throwing. Anything whose divisibility we
 * cannot establish stays null rather than being guessed — a missing number is
 * recoverable, a wrong one is not.
 */
async function normalizeQuantities(db: D1Database, entries: MempoolEntry[]): Promise<void> {
  const assets = new Set<string>();
  for (const e of entries) {
    for (const a of [e.asset, e.give_asset, e.get_asset]) if (a) assets.add(a);
  }
  if (assets.size === 0) return;

  // Bounded: the mempool drains every block and is small, but a caller-facing
  // list still must not become an unbounded IN clause. 200 matches the cap the
  // asset filter on /assets uses, bound as one JSON array because D1 allows
  // only 100 bound values per statement.
  const names = [...assets].slice(0, 200);
  const rows = await db
    .prepare(`SELECT asset, divisible FROM assets WHERE asset IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(names))
    .all<{ asset: string; divisible: number }>()
    .catch(() => null);

  const divisible = new Map<string, boolean>();
  for (const r of rows?.results ?? []) divisible.set(r.asset, r.divisible === 1);

  const scale = (asset: string | null, raw: number | null): number | null => {
    if (!asset || raw === null) return null;
    const d = divisible.get(asset);
    if (d === undefined) return null;
    return d ? raw / 1e8 : raw;
  };

  for (const e of entries) {
    e.give_quantity_normalized = scale(e.give_asset ?? e.asset, e.give_quantity);
    e.get_quantity_normalized = scale(e.get_asset, e.get_quantity);
  }
}

async function fetchMempoolSnapshot(
  env: { CP_API_BASE: string; DB: D1Database }
): Promise<{ entries: MempoolEntry[]; upstreamOk: boolean }> {
  const edgeCache = typeof caches !== "undefined" ? caches.default : undefined;
  const snapshotKey = edgeCache
    ? new Request(MEMPOOL_SNAPSHOT_CACHE_KEY, { method: "GET" })
    : null;
  if (edgeCache && snapshotKey) {
    const cached = await edgeCache.match(snapshotKey).catch(() => undefined);
    if (cached) {
      try {
        const entries = (await cached.json()) as MempoolEntry[];
        return { entries, upstreamOk: true };
      } catch {
        // fall through and refetch
      }
    }
  }

  let raw: MempoolEvent[] = [];
  let upstreamOk = true;
  try {
    // AbortSignal so a hung upstream cannot hold this worker open; the whole
    // point of the endpoint is that it answers fast or not at all.
    const res = await fetch(`${env.CP_API_BASE}/mempool/events?limit=500`, {
      signal: AbortSignal.timeout(6000),
    });
    observeProtocolHeaders(res);
    if (!res.ok) {
      await discard(res);
      throw new Error(`upstream ${res.status}`);
    }
    const body = (await res.json()) as { result?: MempoolEvent[] };
    raw = body.result ?? [];
  } catch {
    upstreamOk = false;
  }

  /**
   * One row per transaction, not per ledger event.
   *
   * A single order produces OPEN_ORDER plus DEBIT plus TRANSACTION_PARSED plus
   * NEW_TRANSACTION. Keeping the FIRST recognised event per tx_hash picks the
   * meaningful one, because the bookkeeping events are not in KIND_BY_EVENT at
   * all -- they are skipped rather than ranked.
   */
  const byTx = new Map<string, MempoolEntry>();
  for (const e of raw) {
    const event = e.event ?? "";
    const kind = KIND_BY_EVENT[event];
    if (!kind) continue;
    const hash = str(e.tx_hash) ?? str(e.params?.tx_hash);
    if (!hash || byTx.has(hash)) continue;
    const p = e.params ?? {};
    byTx.set(hash, {
      tx_hash: hash,
      kind,
      event,
      timestamp: num(e.timestamp),
      source: str(p.source),
      asset: str(p.asset),
      give_asset: str(p.give_asset),
      get_asset: str(p.get_asset),
      // Counterparty names the amount differently per event: an order has
      // give_quantity, a send has quantity, a dispense has dispense_quantity.
      // Folding them onto one field is the whole point of this endpoint.
      give_quantity: num(p.give_quantity) ?? num(p.quantity) ?? num(p.dispense_quantity),
      get_quantity: num(p.get_quantity),
      destination: str(p.destination),
      // An update names its dispenser in `tx_hash`; the closing transaction is the event's own hash.
      dispenser_tx_hash: str(p.dispenser_tx_hash) ?? (event === "DISPENSER_UPDATE" ? str(p.tx_hash) : null),
      dispenser_closing: event === "DISPENSER_UPDATE" && CLOSING_STATUSES.has(p.status),
      btc_amount: num(p.btc_amount),
      give_quantity_normalized: null,
      get_quantity_normalized: null,
    });
  }

  const entries = [...byTx.values()];
  // Newest first — a feed reads top-down. Entries with no timestamp sort last
  // rather than jumping to the top on a falsy comparison.
  entries.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));

  if (upstreamOk) {
    await normalizeQuantities(env.DB, entries).catch(() => {});
    if (edgeCache && snapshotKey) {
      await edgeCache
        .put(
          snapshotKey,
          new Response(JSON.stringify(entries), {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": `public, max-age=${MEMPOOL_SNAPSHOT_TTL_SECONDS}`,
            },
          })
        )
        .catch(() => undefined);
    }
  }

  return { entries, upstreamOk };
}

export async function handleMempool(
  request: Request,
  env: { CP_API_BASE: string; DB: D1Database }
): Promise<Response> {
  const url = new URL(request.url);
  const limit = parseLimit(url.searchParams.get("limit"), 100, 500);
  const kindFilter = url.searchParams.get("kind");

  const { entries: snapshot, upstreamOk } = await fetchMempoolSnapshot(env);

  let entries = snapshot;
  if (kindFilter) {
    const wanted = new Set(kindFilter.split(",").map((k) => k.trim()).filter(Boolean));
    entries = entries.filter((e) => wanted.has(e.kind));
  }
  entries = entries.slice(0, limit);

  return Response.json(
    { entries, count: entries.length, upstream_ok: upstreamOk },
    {
      headers: {
        // Never edge-cache empty upstream error fallbacks: buyers rely on
        // pending mempool dispenses to avoid draining an already-claimed lot.
        "Cache-Control": upstreamOk
          ? cacheControl(url, MEMPOOL_SNAPSHOT_TTL_SECONDS)
          : "no-store",
      },
    }
  );
}
