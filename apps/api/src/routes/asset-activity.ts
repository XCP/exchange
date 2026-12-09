import { isValidAssetParam } from "../lib/crawlers";
import { readD1Cache, writeD1Cache } from "../lib/d1-cache";
import { cacheControl } from "../utils/cache";

/** Bounded allowlist of high-volume currency assets whose 5-table activity
 * rollup is expensive enough to share in D1 across Cloudflare colos. */
const D1_CACHED_ACTIVITY_ASSETS = new Set([
  "XCP",
  "BTC",
  "PEPECASH",
  "BITCRYSTALS",
  "BITCORN",
  "FLDC",
  "SJCX",
  "GEMZ",
]);
const ACTIVITY_D1_TTL_SECONDS = 1800;

export async function handleAssetActivity(
  request: Request,
  db: D1Database,
  asset: string
): Promise<Response> {
  if (!isValidAssetParam(asset)) {
    return Response.json({ error: "Invalid asset" }, { status: 400 });
  }
  const url = new URL(request.url);
  const upper = asset.toUpperCase();
  const cacheKey = D1_CACHED_ACTIVITY_ASSETS.has(upper)
    ? `asset-activity/v1/${upper}`
    : null;

  if (cacheKey) {
    const hit = await readD1Cache(db, cacheKey);
    if (hit) {
      return new Response(hit.body, {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": cacheControl(url, Math.min(300, hit.remaining)),
          "X-Activity-Cache": "HIT",
        },
      });
    }
  }

  const startedAt = Math.floor(Date.now() / 1000);
  // Split base/quote predicates so each UNION arm seeks its dedicated index
  // (`idx_trades_base_asset`, `idx_trades_quote_asset`, `idx_orders_base_asset`,
  // `idx_orders_quote_asset`) rather than forcing an OR scan. Keep each query
  // <= 4 compound SELECT terms to stay under D1's 5-term compound SELECT limit,
  // batched in a single D1 round-trip.
  const marketQuery = `
    SELECT day, SUM(trades) as trades, SUM(orders_placed) as orders_placed
    FROM (
      SELECT DATE(block_time, 'unixepoch') as day, COUNT(*) as trades, 0 as orders_placed
      FROM trades WHERE base_asset = ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, COUNT(*), 0
      FROM trades WHERE quote_asset = ? AND base_asset <> ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, COUNT(*)
      FROM orders WHERE base_asset = ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, COUNT(*)
      FROM orders WHERE quote_asset = ? AND base_asset <> ?
      GROUP BY day
    )
    WHERE day IS NOT NULL
    GROUP BY day
  `;
  const ledgerQuery = `
    SELECT day,
      SUM(dispenses) as dispenses,
      SUM(dispensers_created) as dispensers_created,
      SUM(sends) as sends
    FROM (
      SELECT DATE(block_time, 'unixepoch') as day, COUNT(*) as dispenses, 0 as dispensers_created, 0 as sends
      FROM dispenses WHERE asset = ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, COUNT(*), 0
      FROM dispensers WHERE asset = ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, 0, COUNT(*)
      FROM sends WHERE asset = ?
      GROUP BY day
    )
    WHERE day IS NOT NULL
    GROUP BY day
  `;

  type MarketRow = { day: string; trades: number; orders_placed: number };
  type LedgerRow = { day: string; dispenses: number; dispensers_created: number; sends: number };
  const [marketRes, ledgerRes] = await db.batch([
    db.prepare(marketQuery).bind(upper, upper, upper, upper, upper, upper),
    db.prepare(ledgerQuery).bind(upper, upper, upper),
  ]);

  const byDay = new Map<
    string,
    {
      day: string;
      trades: number;
      dispenses: number;
      orders_placed: number;
      dispensers_created: number;
      sends: number;
    }
  >();
  for (const r of (marketRes.results ?? []) as MarketRow[]) {
    byDay.set(r.day, {
      day: r.day,
      trades: r.trades,
      dispenses: 0,
      orders_placed: r.orders_placed,
      dispensers_created: 0,
      sends: 0,
    });
  }
  for (const r of (ledgerRes.results ?? []) as LedgerRow[]) {
    const existing = byDay.get(r.day);
    if (existing) {
      existing.dispenses = r.dispenses;
      existing.dispensers_created = r.dispensers_created;
      existing.sends = r.sends;
    } else {
      byDay.set(r.day, {
        day: r.day,
        trades: 0,
        dispenses: r.dispenses,
        orders_placed: 0,
        dispensers_created: r.dispensers_created,
        sends: r.sends,
      });
    }
  }
  const activity = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  const payload = JSON.stringify({ activity });
  if (cacheKey) {
    await writeD1Cache(db, cacheKey, payload, startedAt + ACTIVITY_D1_TTL_SECONDS);
  }

  return new Response(payload, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cacheControl(url, 300),
    },
  });
}
