import { freshCounterpartyUrl } from "../lib/fresh-read";
import { initializeUndo, pruneUndo, restoreUndo, writeWithUndo } from "./reorg-undo";
import { acquireLease, WRITER_LOCK_KEY } from "./lock";
import { accountDispensesInBlock } from "../lib/dispense-accounting";
import { repairUnaccountedDispenses } from "./dispense-accounting-repair";
import { OrderMatch, Order, CounterpartyDispenser, fetchCompletedOrderMatch, fetchOrderByHash } from "../lib/counterparty";
import { API_TIMEOUT_MS, LOCK_TIMEOUT_SECONDS, MAX_PAGINATION_PAGES } from "../lib/constants";
import { batchExec } from "../lib/batch";
import { normalizeOrderMatch, normalizeOrder, normalizeDispenser, normalizeDispensePrice, normalizePoolMatch, buildOrderUpsertStmt, buildDispenserUpsertStmt } from "./normalize";
import { aggregateCandlesForPair, candleDeletesSince } from "./aggregate";
import { updatePairStats, updateOrderBookStats } from "./stats";
import { updateDispenserStats } from "./dispenser-stats";
import { scoreNewOrders, scoreNewDispensers, pruneClosedDeals } from "./deal-scores";
import { getMode } from "./state";
import { checkpointStatements, findCommonCheckpoint, sameBlockIdentity, requireProtocolIdentity, type BlockCheckpoint } from "./block-checkpoint";
import { makePoolPair } from "../lib/pools";
import { eventQuantity, normalizeRawQuantity, parseQuantity } from "../lib/quantity";
import { logError, logInfo } from "../lib/log";
import {
  findPoolPairByLpAsset,
  findPoolLpAsset,
  type PoolMatchExecutionContext,
  processOpenPool,
  processPoolDeposit,
  processPoolMatch,
  processPoolUpdate,
  processPoolWithdrawal,
  rebuildPoolFromHistory,
} from "./pools";
import {
  addBalanceSnapshots,
  addCreditDebitLpDelta,
  allocatePoolFees,
  prunePoolBalanceSnapshots,
  loadAppliedPoolBalances,
  refreshPoolFeeTotals,
  type PendingPoolBalances,
} from "./pool-accounting";
import { discard } from "../lib/net";
import { observeProtocolHeaders, throwIfProtocolBlocking } from "../lib/protocol-status";

// Event types we care about for DEX indexing
const DEX_EVENTS = [
  "ORDER_MATCH",
  "ORDER_MATCH_UPDATE",
  "OPEN_ORDER",
  "ORDER_UPDATE",
  "ORDER_FILLED",
  "CANCEL_ORDER",
  "ORDER_EXPIRATION",
  "OPEN_DISPENSER",
  "DISPENSER_UPDATE",
  "DISPENSE",
  "OPEN_POOL",
  "POOL_UPDATE",
  "NEW_POOL_DEPOSIT",
  "NEW_POOL_WITHDRAWAL",
  "POOL_MATCH",
  "ASSET_ISSUANCE",
  "CREDIT",
  "DEBIT",
  "SEND",
  "ENHANCED_SEND",
  "MPMA_SEND",
].join(",");

interface BlockEvent {
  event_index: number;
  event: string;
  params: Record<string, unknown>;
  tx_hash: string | null;
  block_index?: number;  // Present in /v2/events, absent in /blocks/{N}/events
  block_time?: number;   // Present in some event types (ORDER_MATCH, OPEN_ORDER) but not others
}

interface RollbackPlan {
  checkpoint: BlockCheckpoint;
  pairs: { pair: string; base_asset: string; quote_asset: string }[];
  assets: { asset: string }[];
  pools: string[];
  earliestTime: number | null;
}

interface PostprocessPlan {
  pairs: [string, { base: string; quote: string; baseLongname: string | null; quoteLongname: string | null; earliestTime: number }][];
  assets: [string, string | null][];
  orderPairs: string[];
  orderBookPairs?: string[];
  pools: string[];
  ordersChanged: boolean;
  listingsClosed: boolean;
}

interface SyncResult {
  blocks_processed: number;
  last_block: number;
  current_block: number;
  trades_inserted: number;
  orders_upserted: number;
  orders_closed: number;
  dispensers_upserted: number;
  dispensers_updated: number;
  dispenses_inserted: number;
  sends_inserted: number;
  pools_updated: number;
  pool_deposits_inserted: number;
  pool_withdrawals_inserted: number;
  pool_matches_inserted: number;
  pool_fee_accruals_inserted: number;
}

interface PoolReserveState {
  assetA: string;
  assetB: string;
  reserveA: number;
  reserveB: number;
}

function poolUpdateKey(pair: string, txHash: string | undefined): string | null {
  return txHash ? `${pair}\u0000${txHash}` : null;
}

function poolPrice(reserveA: number | null, reserveB: number | null): number | null {
  if (reserveA == null || reserveB == null || reserveA <= 0 || reserveB <= 0) return null;
  return reserveB / reserveA;
}

function getPoolUpdateState(params: Record<string, unknown>): PoolReserveState | null {
  const assetA = params.asset_a as string | undefined;
  const assetB = params.asset_b as string | undefined;
  if (!assetA || !assetB) return null;
  return {
    assetA,
    assetB,
    reserveA: eventQuantity(params, "reserve_a_normalized", "reserve_a", "asset_a_info"),
    reserveB: eventQuantity(params, "reserve_b_normalized", "reserve_b", "asset_b_info"),
  };
}

function computePoolMatchExecutionContext(
  params: Record<string, unknown>,
  afterState: PoolReserveState | null
): PoolMatchExecutionContext | undefined {
  if (!afterState) return undefined;

  const forwardAsset = params.forward_asset as string | undefined;
  const backwardAsset = params.backward_asset as string | undefined;
  if (!forwardAsset || !backwardAsset) return undefined;

  const forwardQuantity = eventQuantity(params, "forward_quantity_normalized", "forward_quantity", "forward_asset_info");
  const backwardQuantity = eventQuantity(params, "backward_quantity_normalized", "backward_quantity", "backward_asset_info");
  if (forwardQuantity <= 0 || backwardQuantity <= 0) return undefined;

  let reserveABefore = afterState.reserveA;
  let reserveBBefore = afterState.reserveB;

  if (backwardAsset === afterState.assetA && forwardAsset === afterState.assetB) {
    reserveABefore -= backwardQuantity;
    reserveBBefore += forwardQuantity;
  } else if (backwardAsset === afterState.assetB && forwardAsset === afterState.assetA) {
    reserveBBefore -= backwardQuantity;
    reserveABefore += forwardQuantity;
  } else {
    return undefined;
  }

  if (reserveABefore < 0 || reserveBBefore < 0) return undefined;

  const effectivePrice = forwardAsset === afterState.assetB
    ? forwardQuantity / backwardQuantity
    : backwardQuantity / forwardQuantity;

  return {
    reserveABefore,
    reserveBBefore,
    reserveAAfter: afterState.reserveA,
    reserveBAfter: afterState.reserveB,
    effectivePrice,
    priceBefore: poolPrice(reserveABefore, reserveBBefore),
    priceAfter: poolPrice(afterState.reserveA, afterState.reserveB),
  };
}

async function fetchCurrentBlock(
  apiBase: string
): Promise<BlockCheckpoint> {
  const res = await fetch(freshCounterpartyUrl(`${apiBase}/blocks/last`), { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  observeProtocolHeaders(res);
  if (!res.ok) {
    await throwIfProtocolBlocking(res);
    await discard(res);
    throw new Error(`Failed to fetch last block: ${res.status}`);
  }
  const data: { result: BlockCheckpoint } =
    await res.json();
  requireProtocolIdentity(data.result);
  return data.result;
}

async function fetchBlockInfo(
  apiBase: string,
  blockIndex: number
): Promise<BlockCheckpoint & { previous_block_hash: string }> {
  const res = await fetch(freshCounterpartyUrl(`${apiBase}/blocks/${blockIndex}`), { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  observeProtocolHeaders(res);
  if (!res.ok) {
    await throwIfProtocolBlocking(res);
    await discard(res);
    throw new Error(`Failed to fetch block ${blockIndex}: ${res.status}`);
  }
  const data: { result: BlockCheckpoint & { previous_block_hash: string } } = await res.json();
  requireProtocolIdentity(data.result);
  if (data.result.block_index !== blockIndex) throw new Error("Wrong block identity returned");
  return data.result;
}

interface BlockEventPage {
  result: BlockEvent[];
  next_cursor: number | null;
}

async function fetchBlockEventPage(
  url: URL,
  blockIndex: number
): Promise<{ page: BlockEventPage; usedLimit: number }> {
  const attemptUrl = new URL(url.toString());
  let transportAttempts = 0;

  while (true) {
    try {
      const res = await fetch(freshCounterpartyUrl(attemptUrl.toString()), {
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      observeProtocolHeaders(res);
      if (!res.ok) {
        await throwIfProtocolBlocking(res);
        if (res.status === 422) {
          let problem: { error?: string; message?: string } | null = null;
          try {
            problem = await res.json<{ error?: string; message?: string }>();
          } catch {
            // Non-JSON 422 falls through to the standard error below.
          }
          if (problem?.error === "response_too_large") {
            const currentLimit = Number(attemptUrl.searchParams.get("limit"));
            if (Number.isSafeInteger(currentLimit) && currentLimit > 1) {
              const nextLimit = Math.max(1, Math.floor(currentLimit / 2));
              attemptUrl.searchParams.set("limit", String(nextLimit));
              transportAttempts = 0;
              logInfo("BLOCK_EVENT_PAGE_SHRUNK", {
                block_index: blockIndex,
                cursor: attemptUrl.searchParams.get("cursor"),
                from_limit: currentLimit,
                to_limit: nextLimit,
              });
              continue;
            }
            if (attemptUrl.searchParams.get("verbose") === "true") {
              attemptUrl.searchParams.set("verbose", "false");
              transportAttempts = 0;
              logInfo("BLOCK_EVENT_VERBOSE_FALLBACK", {
                block_index: blockIndex,
                cursor: attemptUrl.searchParams.get("cursor"),
              });
              continue;
            }
          }
          throw new Error(`Failed to fetch events for block ${blockIndex}: 422`);
        }
        await discard(res);
        throw new Error(`Failed to fetch events for block ${blockIndex}: ${res.status}`);
      }
      const page = await res.json<BlockEventPage>();
      const usedLimit = Number(attemptUrl.searchParams.get("limit")) || 100;
      return { page, usedLimit };
    } catch (error) {
      // workerd can receive response headers and then lose the connection while
      // reading JSON. Retry this read-only page once, before any events or cursor
      // are accepted, instead of repeating the entire sync on the next cron.
      // HTTP throttling, invalid JSON and other application errors still fail.
      const transportFailure = error instanceof Error &&
        ["Network connection lost.", "fetch failed", "terminated"].includes(error.message);
      if (transportAttempts !== 0 || !transportFailure) throw error;
      transportAttempts++;
      logInfo("BLOCK_EVENT_PAGE_RETRY", {
        block_index: blockIndex,
        cursor: attemptUrl.searchParams.get("cursor"),
      });
      await new Promise<void>(resolve => setTimeout(resolve, 250));
    }
  }
}

async function fetchBlockEvents(
  apiBase: string,
  blockIndex: number
): Promise<BlockEvent[]> {
  const events: BlockEvent[] = [];
  let cursor: string | null = null;
  const seenCursors = new Set<string>();
  let pages = 0;
  let pageLimit = 100;

  // Paginate through all events in the block
  while (true) {
    if (++pages > MAX_PAGINATION_PAGES) throw new Error(`Event pagination exceeded limit for block ${blockIndex}`);
    const url = new URL(
      `${apiBase}/blocks/${blockIndex}/events`
    );
    url.searchParams.set("event_name", DEX_EVENTS);
    url.searchParams.set("verbose", "true");
    url.searchParams.set("limit", String(pageLimit));
    if (cursor) url.searchParams.set("cursor", cursor);

    const { page: data, usedLimit } = await fetchBlockEventPage(url, blockIndex);

    events.push(...data.result);

    if (!data.next_cursor || data.result.length === 0) break;
    cursor = String(data.next_cursor);
    if (seenCursors.has(cursor)) throw new Error(`Repeated event cursor for block ${blockIndex}`);
    seenCursors.add(cursor);

    // Ramp page size back up after a shrunken page so a single oversized
    // event does not keep the rest of the block pinned at limit=1.
    pageLimit = Math.min(100, Math.max(1, usedLimit * 2));
  }

  return events;
}

async function seedPoolPairsForAssets(
  db: D1Database,
  assets: Iterable<string>,
  knownPoolPairByLp: Map<string, string>
): Promise<void> {
  const candidates = [...new Set(assets)].filter((asset) => asset && !knownPoolPairByLp.has(asset));
  const chunkSize = 90;

  for (let i = 0; i < candidates.length; i += chunkSize) {
    const chunk = candidates.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = await db
      .prepare(`SELECT lp_asset, pair FROM pools WHERE lp_asset IN (${placeholders})`)
      .bind(...chunk)
      .all<{ lp_asset: string; pair: string }>();

    for (const row of rows.results) {
      knownPoolPairByLp.set(row.lp_asset, row.pair);
    }
  }
}

function extractAssetLongname(info: unknown): string | null {
  if (info && typeof info === "object" && "asset_longname" in (info as Record<string, unknown>)) {
    const ln = (info as Record<string, unknown>).asset_longname;
    return typeof ln === "string" && ln.length > 0 ? ln : null;
  }
  return null;
}

function processOrderMatch(
  params: Record<string, unknown>,
  blockIndex: number,
  blockTime: number
): {
  stmt: (db: D1Database) => D1PreparedStatement;
  pair: string;
  base: string;
  quote: string;
  baseLongname: string | null;
  quoteLongname: string | null;
  earliestTime: number;
} {
  const match: OrderMatch = {
    id: params.id as string,
    tx0_hash: params.tx0_hash as string,
    tx1_hash: params.tx1_hash as string,
    tx0_address: params.tx0_address as string,
    tx1_address: params.tx1_address as string,
    forward_asset: params.forward_asset as string,
    backward_asset: params.backward_asset as string,
    forward_quantity: 0,
    backward_quantity: 0,
    forward_quantity_normalized: params.forward_quantity_normalized as string,
    backward_quantity_normalized: params.backward_quantity_normalized as string,
    block_index: blockIndex,
    block_time: blockTime,
    status: "completed",
  };

  const t = normalizeOrderMatch(match);

  // Extract longnames from verbose asset info
  const fwdLongname = extractAssetLongname(params.forward_asset_info);
  const bwdLongname = extractAssetLongname(params.backward_asset_info);
  const baseLongname = t.base_asset === match.forward_asset ? fwdLongname : bwdLongname;
  const quoteLongname = t.quote_asset === match.forward_asset ? fwdLongname : bwdLongname;

  return {
    pair: t.pair,
    base: t.base_asset,
    quote: t.quote_asset,
    baseLongname,
    quoteLongname,
    earliestTime: blockTime,
    stmt: (db) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO trades
           (match_id, pair, base_asset, quote_asset, block_index, block_time,
            price, amount, volume, side, maker, taker, tx0_hash, tx1_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          t.match_id, t.pair, t.base_asset, t.quote_asset,
          t.block_index, t.block_time, t.price, t.amount, t.volume,
          t.side, t.maker, t.taker, t.tx0_hash, t.tx1_hash
        ),
  };
}

function processPoolTrade(
  params: Record<string, unknown>,
  lpAsset: string,
  eventIndex: number,
  blockIndex: number,
  blockTime: number
): {
  stmt: (db: D1Database) => D1PreparedStatement;
  pair: string;
  base: string;
  quote: string;
  baseLongname: string | null;
  quoteLongname: string | null;
  earliestTime: number;
} | null {
  const txHash = params.tx_hash as string | undefined;
  const source = params.source as string | undefined;
  const forwardAsset = params.forward_asset as string | undefined;
  const backwardAsset = params.backward_asset as string | undefined;
  if (!txHash || !source || !forwardAsset || !backwardAsset) return null;

  const forwardQuantity = eventQuantity(params, "forward_quantity_normalized", "forward_quantity", "forward_asset_info");
  const backwardQuantity = eventQuantity(params, "backward_quantity_normalized", "backward_quantity", "backward_asset_info");
  if (forwardQuantity <= 0 || backwardQuantity <= 0) return null;

  const t = normalizePoolMatch({
    event_index: eventIndex,
    tx_hash: txHash,
    order_tx_hash: (params.order_tx_hash as string | undefined) ?? null,
    source,
    lp_asset: lpAsset,
    forward_asset: forwardAsset,
    backward_asset: backwardAsset,
    forward_quantity_normalized: String(forwardQuantity),
    backward_quantity_normalized: String(backwardQuantity),
    block_index: blockIndex,
    block_time: blockTime,
  });

  const fwdLongname = extractAssetLongname(params.forward_asset_info);
  const bwdLongname = extractAssetLongname(params.backward_asset_info);
  const baseLongname = t.base_asset === forwardAsset ? fwdLongname : bwdLongname;
  const quoteLongname = t.quote_asset === forwardAsset ? fwdLongname : bwdLongname;

  return {
    pair: t.pair,
    base: t.base_asset,
    quote: t.quote_asset,
    baseLongname,
    quoteLongname,
    earliestTime: blockTime,
    stmt: (db) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO trades
           (match_id, pair, base_asset, quote_asset, block_index, block_time,
            price, amount, volume, side, maker, taker, tx0_hash, tx1_hash,
            source_type, lp_asset, order_tx_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          t.match_id, t.pair, t.base_asset, t.quote_asset,
          t.block_index, t.block_time, t.price, t.amount, t.volume,
          t.side, t.maker, t.taker, t.tx0_hash, t.tx1_hash,
          t.source_type, t.lp_asset, t.order_tx_hash
        ),
  };
}

function processOpenOrder(
  params: Record<string, unknown>,
  blockIndex: number,
  blockTime: number,
  now: number
): { stmt: (db: D1Database) => D1PreparedStatement; pair: string } | null {
  // Core emits OPEN_ORDER for the parsed attempt, including attempts it has
  // already rejected. Those rows carry status="invalid: ..." and may quite
  // correctly have a zero quantity. They are not an order-book mutation and
  // must not be normalized or stored. Treating the event name alone as proof
  // of an open order made one invalid order poison the block checkpoint: every
  // cron retried the same block and the entire exchange index froze behind it.
  if (params.status !== "open") return null;

  const order: Order = {
    tx_hash: params.tx_hash as string,
    tx_index: params.tx_index as number,
    source: params.source as string,
    give_asset: params.give_asset as string,
    get_asset: params.get_asset as string,
    give_quantity: 0,
    give_remaining: 0,
    get_quantity: 0,
    get_remaining: 0,
    expiration: params.expiration as number,
    expire_index: params.expire_index as number,
    block_index: blockIndex,
    block_time: blockTime,
    status: "open",
    give_quantity_normalized: (params.give_quantity_normalized as string) ?? "",
    get_quantity_normalized: (params.get_quantity_normalized as string) ?? "",
    give_remaining_normalized: params.give_remaining_normalized as string,
    get_remaining_normalized: params.get_remaining_normalized as string,
  };

  const o = normalizeOrder(order);

  return { stmt: (db) => buildOrderUpsertStmt(db, o, now), pair: o.pair };
}

function processOrderPartialFill(
  txHash: string,
  giveRemaining: number,
  getRemaining: number
): (db: D1Database) => D1PreparedStatement {
  return (db) =>
    db
      .prepare(
        `UPDATE orders SET give_remaining = ?, get_remaining = ?,
           remaining = MAX(0, CASE WHEN side = 'bid' THEN ? ELSE ? END),
           status = 'open', closed_at = NULL
         WHERE tx_hash = ?`
      )
      .bind(giveRemaining, getRemaining, getRemaining, giveRemaining, txHash);
}

function processOrderClose(
  params: Record<string, unknown>,
  now: number,
  closedStatus: string = 'closed'
): (db: D1Database) => D1PreparedStatement {
  // ORDER_UPDATE uses tx_hash, CANCEL_ORDER uses offer_hash, ORDER_EXPIRATION uses order_hash
  const txHash = (params.tx_hash ?? params.offer_hash ?? params.order_hash) as string;

  // Status-only updates (notably BTC settlement) must preserve residual dust.
  // When supplied, event quantities are applied immediately before this closure.

  return (db) =>
    db
      .prepare(
        `UPDATE orders SET status = ?, closed_at = ?
         WHERE tx_hash = ? AND status = 'open'`
      )
      .bind(closedStatus, now, txHash);
}

function processOpenDispenser(
  params: Record<string, unknown>,
  blockIndex: number,
  blockTime: number,
  now: number
): ((db: D1Database) => D1PreparedStatement) | null {
  const raw: CounterpartyDispenser = {
    tx_hash: params.tx_hash as string,
    tx_index: params.tx_index as number,
    source: params.source as string,
    asset: params.asset as string,
    give_quantity: 0,
    give_quantity_normalized: params.give_quantity_normalized as string,
    escrow_quantity: 0,
    escrow_quantity_normalized: params.escrow_quantity_normalized as string,
    give_remaining: 0,
    give_remaining_normalized: params.give_remaining_normalized as string,
    satoshirate: params.satoshirate as number,
    satoshirate_normalized: params.satoshirate_normalized as string,
    satoshi_price: params.satoshirate as number,
    price: 0,
    price_normalized: (params.price_normalized as string) ?? "0",
    status: params.status as number,
    dispense_count: (params.dispense_count as number) ?? 0,
    block_index: blockIndex,
    block_time: blockTime,
    oracle_address: (params.oracle_address as string | null) ?? null,
  };

  const d = normalizeDispenser(raw);
  if (!d) return null;

  return (db) => buildDispenserUpsertStmt(db, d, now);
}

function processDispenserUpdate(
  params: Record<string, unknown>,
  now: number
): (db: D1Database) => D1PreparedStatement {
  const txHash = params.tx_hash as string;
  const status = params.status as number;

  // Normalize give_remaining: prefer _normalized, fall back to raw + asset_info.divisible
  let giveRemaining: number | null = null;
  if (params.give_remaining_normalized != null) {
    giveRemaining = parseFloat(params.give_remaining_normalized as string);
  } else if (params.give_remaining != null) {
    giveRemaining = normalizeRawQuantity(
      params.give_remaining as number,
      params.asset_info as Record<string, unknown> | undefined
    );
  }
  if (giveRemaining != null && !isFinite(giveRemaining)) giveRemaining = null;

  const dispenseCount = (params.dispense_count as number | undefined) ?? null;

  // Update fields independently. Delayed close events supply remaining=0 but
  // omit dispense_count; status-only closing events omit both quantities.
  return (db) =>
    db
      .prepare(
        `UPDATE dispensers SET status = ?,
         give_remaining = COALESCE(?, give_remaining),
         dispense_count = COALESCE(?, dispense_count),
         closed_at = CASE WHEN ? >= 10 THEN ? ELSE NULL END
         WHERE tx_hash = ?`
      )
      .bind(status, giveRemaining, dispenseCount, status, now, txHash);
}
function processDispense(
  params: Record<string, unknown>,
  blockIndex: number,
  blockTime: number
): { stmt: (db: D1Database) => D1PreparedStatement; asset: string } {
  const dispenseQty = parseFloat(
    params.dispense_quantity_normalized as string
  );
  const btcAmount = parseFloat(params.btc_amount_normalized as string);
  const price = normalizeDispensePrice(dispenseQty, btcAmount);

  return {
    asset: params.asset as string,
    stmt: (db) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO dispenses
           (tx_hash, dispense_index, dispenser_tx_hash, source, destination,
            asset, dispense_quantity, btc_amount, price,
            block_index, block_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          params.tx_hash as string,
          params.dispense_index as number,
          params.dispenser_tx_hash as string,
          params.source as string,
          params.destination as string,
          params.asset as string,
          dispenseQty,
          btcAmount,
          price,
          blockIndex,
          blockTime
        ),
  };
}

/**
 * Process all DEX events from new blocks since our last checkpoint.
 * This replaces the full-snapshot approach with incremental block-following.
 */
export async function syncBlocks(
  db: D1Database,
  apiBase: string,
  maxBlocks: number = 10,
  options: { lockHeld?: boolean } = {}
): Promise<SyncResult> {
  const noopResult: SyncResult = {
    blocks_processed: 0,
    last_block: 0,
    current_block: 0,
    trades_inserted: 0,
    orders_upserted: 0,
    orders_closed: 0,
    dispensers_upserted: 0,
    dispensers_updated: 0,
    dispenses_inserted: 0,
    sends_inserted: 0,
    pools_updated: 0,
    pool_deposits_inserted: 0,
    pool_withdrawals_inserted: 0,
    pool_matches_inserted: 0,
    pool_fee_accruals_inserted: 0,
  };

  // Only run when in FOLLOWING mode
  const mode = await getMode(db);
  if (mode !== "FOLLOWING") return noopResult;

  const now = Math.floor(Date.now() / 1000);

  // Advisory lock: prevent concurrent syncBlocks (cron overlap or cron + manual).
  // When called from scheduled(), the caller already holds the shared writer lease.
  const lease = options.lockHeld
    ? null
    : await acquireLease(db, WRITER_LOCK_KEY, LOCK_TIMEOUT_SECONDS, now);
  if (!options.lockHeld && !lease) return noopResult;

  try {
  // Get our last processed block + stored hash (for reorg detection)
  const [lastRow, lastHashRow, rollbackRow, pendingRow, postprocessRow] = await Promise.all([
    db.prepare(`SELECT value FROM indexer_state WHERE key = 'last_block_index'`).first<{ value: string }>(),
    db.prepare(`SELECT value FROM indexer_state WHERE key = 'last_block_hash'`).first<{ value: string }>(),
    db.prepare(`SELECT value FROM indexer_state WHERE key = 'rollback_plan'`).first<{ value: string }>(),
    db.prepare(`SELECT value FROM indexer_state WHERE key = 'pending_block'`).first<{ value: string }>(),
    db.prepare(`SELECT value FROM indexer_state WHERE key = 'pending_postprocess'`).first<{ value: string }>(),
  ]);

  const currentBlock = await fetchCurrentBlock(apiBase);
  let lastBlock = lastRow ? parseInt(lastRow.value, 10) : currentBlock.block_index - 1;

  await initializeUndo(db, lastBlock);

  // Reorg detection
  const savedRollback: RollbackPlan | null = rollbackRow ? JSON.parse(rollbackRow.value) : null;
  let rollbackCheckpoint: BlockCheckpoint | null = savedRollback?.checkpoint ?? null;
  let previousIdentity = await db.prepare(`SELECT block_index,block_hash,block_time,ledger_hash,messages_hash
    FROM indexer_block_checkpoints WHERE block_index=?`).bind(lastBlock).first<BlockCheckpoint>();

  if (savedRollback) {
    if (!sameBlockIdentity(savedRollback.checkpoint, await fetchBlockInfo(apiBase, savedRollback.checkpoint.block_index))) {
      throw new Error("Chain changed during rollback; operator recovery required");
    }
  } else if (currentBlock.block_index < lastBlock) {
    // Chain tip went backwards - obvious reorg
    logInfo("CHAIN_REORG_DETECTED", {
      reason: "tip_behind_checkpoint",
      chain_tip: currentBlock.block_index,
      checkpoint: lastBlock,
    });
    rollbackCheckpoint = await findCommonCheckpoint(db, currentBlock.block_index, height => fetchBlockInfo(apiBase, height),
      !!(previousIdentity?.ledger_hash && previousIdentity.messages_hash));
  } else if (lastHashRow) {
    // Same-height reorg detection: verify our checkpoint block hash hasn't changed
    const checkpoint = currentBlock.block_index === lastBlock ? currentBlock : await fetchBlockInfo(apiBase, lastBlock);
    const protocolChanged = previousIdentity !== null && !sameBlockIdentity(previousIdentity, checkpoint);
    if (checkpoint.block_hash !== lastHashRow.value || protocolChanged) {
      logInfo("CHAIN_REORG_DETECTED", {
        reason: "checkpoint_hash_mismatch",
        block_index: lastBlock,
        stored_hash_prefix: lastHashRow.value.slice(0, 16),
        actual_hash_prefix: checkpoint.block_hash.slice(0, 16),
      });
      rollbackCheckpoint = await findCommonCheckpoint(db, lastBlock - 1, height => fetchBlockInfo(apiBase, height), protocolChanged);
    }
  }

  // A hash first observed after a reorg is not evidence of the old chain.
  // Seed retained history only after verifying the existing checkpoint.
  // On a caught-up 0-block tick whose stored checkpoint already carries the
  // verified protocol identity, skip the redundant checkpoint write batch.
  if (!rollbackCheckpoint && lastHashRow) {
    const header = lastBlock === currentBlock.block_index ? currentBlock : await fetchBlockInfo(apiBase, lastBlock);
    if (header.block_hash !== lastHashRow.value || (previousIdentity && !sameBlockIdentity(previousIdentity, header)))
      throw new Error("Checkpoint changed during verification");
    const caughtUpUnchanged =
      lastBlock === currentBlock.block_index &&
      previousIdentity !== null &&
      previousIdentity.block_hash === header.block_hash &&
      previousIdentity.block_time === header.block_time &&
      previousIdentity.ledger_hash === header.ledger_hash &&
      previousIdentity.messages_hash === header.messages_hash;
    if (!caughtUpUnchanged) {
      await db.batch(checkpointStatements(db, { ...header, block_index: lastBlock }));
    }
    previousIdentity = header;
  }
  if (!rollbackCheckpoint && pendingRow) {
    const pending = JSON.parse(pendingRow.value) as BlockCheckpoint;
    if (pending.block_index !== lastBlock + 1) throw new Error("Unexpected pending block checkpoint");
    if (!sameBlockIdentity(pending, await fetchBlockInfo(apiBase, pending.block_index))) {
      rollbackCheckpoint = await findCommonCheckpoint(db, lastBlock, height => fetchBlockInfo(apiBase, height), true);
    }
  }
  const rollbackTo = rollbackCheckpoint?.block_index ?? null;

  // A deployment may introduce last_block_time while the indexer is already
  // caught up, leaving no new block to populate it in the processing loop.
  // Skip when previousIdentity already holds the verified timestamp.
  if (rollbackTo === null && lastBlock === currentBlock.block_index &&
      previousIdentity?.block_time !== currentBlock.block_time) {
    await db.prepare(
      `INSERT INTO indexer_state (key, value) VALUES ('last_block_time', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value
       WHERE value != excluded.value`
    ).bind(String(currentBlock.block_time)).run();
  }

  if (rollbackTo !== null) {

    // Gather context BEFORE deleting any rows

    // Affected pairs/assets for stats recalculation
    const [
      affectedReorgPairs,
      affectedReorgAssets,
      affectedPoolUpdates,
      affectedPoolDeposits,
      affectedPoolWithdrawals,
      affectedPoolMatches,
      affectedPoolBalanceEvents,
      affectedPoolFeeAccruals,
    ] = await Promise.all([
      db
        .prepare(
          `SELECT DISTINCT pair, base_asset, quote_asset FROM trades WHERE block_index > ?`
        )
        .bind(rollbackTo)
        .all<{ pair: string; base_asset: string; quote_asset: string }>(),
      // Sales, and dispensers that were opened, drained or closed: the journal
      // names the older ones whose state is about to be put back.
      db
        .prepare(
          `SELECT asset FROM dispenses WHERE block_index > ?1
           UNION
           SELECT asset FROM dispensers WHERE block_index > ?1
           UNION
           SELECT asset FROM dispensers WHERE tx_hash IN (
             SELECT json_extract(row_key, '$.tx_hash') FROM reorg_undo
             WHERE block_index > ?1 AND table_name = 'dispensers')`
        )
        .bind(rollbackTo)
        .all<{ asset: string }>(),
      db
        .prepare(`SELECT DISTINCT lp_asset FROM pool_updates WHERE block_index > ?`)
        .bind(rollbackTo)
        .all<{ lp_asset: string }>(),
      db
        .prepare(`SELECT DISTINCT lp_asset FROM pool_deposits WHERE block_index > ?`)
        .bind(rollbackTo)
        .all<{ lp_asset: string }>(),
      db
        .prepare(`SELECT DISTINCT lp_asset FROM pool_withdrawals WHERE block_index > ?`)
        .bind(rollbackTo)
        .all<{ lp_asset: string }>(),
      db
        .prepare(`SELECT DISTINCT lp_asset FROM pool_matches WHERE block_index > ?`)
        .bind(rollbackTo)
        .all<{ lp_asset: string }>(),
      db
        .prepare(`SELECT DISTINCT lp_asset FROM pool_lp_balance_events WHERE block_index > ?`)
        .bind(rollbackTo)
        .all<{ lp_asset: string }>(),
      db
        .prepare(`SELECT DISTINCT lp_asset FROM pool_fee_accruals WHERE block_index > ?`)
        .bind(rollbackTo)
        .all<{ lp_asset: string }>(),
    ]);
    const affectedReorgPools = new Set<string>([
      ...affectedPoolUpdates.results.map((r) => r.lp_asset),
      ...affectedPoolDeposits.results.map((r) => r.lp_asset),
      ...affectedPoolWithdrawals.results.map((r) => r.lp_asset),
      ...affectedPoolMatches.results.map((r) => r.lp_asset),
      ...affectedPoolBalanceEvents.results.map((r) => r.lp_asset),
      ...affectedPoolFeeAccruals.results.map((r) => r.lp_asset),
    ]);

    // Earliest block_time in invalidated blocks - used for candle cleanup
    const rollbackBlock = await db
      .prepare(`SELECT MIN(block_time) as t FROM trades WHERE block_index > ?`)
      .bind(rollbackTo)
      .first<{ t: number | null }>();

    const plan: RollbackPlan = savedRollback ?? {
      checkpoint: rollbackCheckpoint!, pairs: affectedReorgPairs.results,
      assets: affectedReorgAssets.results, pools: [...affectedReorgPools],
      earliestTime: rollbackBlock?.t ?? null,
    };
    if (!savedRollback) {
      await db.prepare(`INSERT INTO indexer_state(key, value) VALUES ('rollback_plan', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(plan)).run();
    }
    const candleDeletes = plan.earliestTime === null ? [] : plan.pairs.flatMap(p =>
      candleDeletesSince(db, p.pair, plan.earliestTime!));

    // Restore exact quantities and statuses before removing orphan history.
    await restoreUndo(db, rollbackTo);
    // Core rollback: delete invalidated data
    await db.batch([
      db.prepare(`DELETE FROM trades WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM dispenses WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM orders WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM dispensers WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM sends WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM pool_updates WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM pool_deposits WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM pool_withdrawals WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM pool_matches WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM pool_lp_balance_events WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM pool_lp_balance_snapshots WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`DELETE FROM pool_fee_accruals WHERE block_index > ?`).bind(rollbackTo),
      db.prepare(`SELECT CASE WHEN EXISTS (SELECT 1 FROM pool_lp_balances
        WHERE lp_asset IN (SELECT value FROM json_each(?))
          AND (balance_raw < 0 OR balance_raw > 9007199254740991))
        THEN json('Invalid LP rollback balance') ELSE 1 END`).bind(JSON.stringify(plan.pools)),
    ]);

    // Candle deletes in separate batches (one per pair and interval, could exceed D1's 100-stmt limit)
    await batchExec(db, candleDeletes);

    // Recalculate stats for affected pairs and assets
    for (const p of plan.pairs) {
      await aggregateCandlesForPair(db, p.pair, plan.earliestTime ?? 0);
      await updatePairStats(db, p.pair, p.base_asset, p.quote_asset);
    }
    for (const a of plan.assets) {
      await updateDispenserStats(db, a.asset);
    }
    for (const lpAsset of plan.pools) {
      await rebuildPoolFromHistory(db, lpAsset, { rollbackTo });
      // The event-delete trigger reversed exactly the orphan deltas. A full
      // LP history rebuild would erase opening balances missing from history.
      await refreshPoolFeeTotals(db, lpAsset);
      await db.prepare(`UPDATE pool_lp_balances SET updated_block_index = ?, updated_block_time = ?
        WHERE lp_asset = ? AND updated_block_index > ?`)
        .bind(rollbackTo, plan.checkpoint.block_time, lpAsset, rollbackTo).run();
    }
    // Recalculate order book stats after reorg
    await updateOrderBookStats(db, now);

    await db.batch([
      ...checkpointStatements(db, plan.checkpoint),
      db.prepare(`DELETE FROM indexer_state WHERE key IN ('rollback_plan', 'pending_block')`),
    ]);

    lastBlock = rollbackTo;
  }

  await repairUnaccountedDispenses(db, lastBlock);

  // Don't process more than maxBlocks at a time
  const targetBlock = Math.min(lastBlock + maxBlocks, currentBlock.block_index);

  const result: SyncResult = {
    blocks_processed: 0,
    last_block: lastBlock,
    current_block: currentBlock.block_index,
    trades_inserted: 0,
    orders_upserted: 0,
    orders_closed: 0,
    dispensers_upserted: 0,
    dispensers_updated: 0,
    dispenses_inserted: 0,
    sends_inserted: 0,
    pools_updated: 0,
    pool_deposits_inserted: 0,
    pool_withdrawals_inserted: 0,
    pool_matches_inserted: 0,
    pool_fee_accruals_inserted: 0,
  };

  // A checkpoint can commit before derived stats finish. Retain only touched
  // identities so a caught-up retry can finish them without a global sweep.
  const previousPostprocess: PostprocessPlan | null = postprocessRow ? JSON.parse(postprocessRow.value) : null;
  let expectedPreviousHash = rollbackCheckpoint?.block_hash ?? lastHashRow?.value;
  previousIdentity = rollbackCheckpoint ?? previousIdentity;
  // Track affected pairs/assets for post-processing
  const affectedPairs = new Map<
    string,
    { base: string; quote: string; baseLongname: string | null; quoteLongname: string | null; earliestTime: number }
  >(previousPostprocess?.pairs);
  const trackTrade = (trade: {
    pair: string; base: string; quote: string;
    baseLongname: string | null; quoteLongname: string | null; earliestTime: number;
  }) => {
    const existing = affectedPairs.get(trade.pair);
    affectedPairs.set(trade.pair, {
      base: trade.base,
      quote: trade.quote,
      baseLongname: existing?.baseLongname ?? trade.baseLongname,
      quoteLongname: existing?.quoteLongname ?? trade.quoteLongname,
      earliestTime: Math.min(existing?.earliestTime ?? trade.earliestTime, trade.earliestTime),
    });
  };
  const affectedDispenseAssets = new Map<string, string | null>(previousPostprocess?.assets);
  /** Pairs whose BOOK changed this run — a new listing to deal-score even
   *  when nothing traded in that pair (affectedPairs only sees fills). */
  const newOrderPairs = new Set<string>(previousPostprocess?.orderPairs);
  const changedOrderBookPairs = new Set<string>(previousPostprocess?.orderBookPairs);
  const changedOrderHashes = new Set<string>();
  const needsGlobalOrderBookRefresh =
    !!previousPostprocess?.ordersChanged && previousPostprocess.orderBookPairs === undefined;
  const affectedPools = new Set<string>(previousPostprocess?.pools);
  const knownPoolLpByPair = new Map<string, string>();
  const knownPoolPairByLp = new Map<string, string>();

  for (let blockIdx = lastBlock + 1; blockIdx <= targetBlock; blockIdx++) {
    const header = await fetchBlockInfo(apiBase, blockIdx);
    const events = await fetchBlockEvents(apiBase, blockIdx);
    const appliedPoolBalances = await loadAppliedPoolBalances(db, blockIdx);

    // Sort by event_index ASC - the Counterparty API returns DESC order,
    // but we need ASC so that OPEN_ORDER runs before ORDER_UPDATE (fill)
    // when an order is created and filled in the same block.
    events.sort((a, b) => a.event_index - b.event_index);

    const restartDepositTxHashes = new Set<string>();
    const creditDebitAssets = new Set<string>();
    for (const ev of events) {
      const params = ev.params;
      if (ev.event === "OPEN_POOL") {
        const lpAsset = params.lp_asset as string | undefined;
        const assetA = params.asset_a as string | undefined;
        const assetB = params.asset_b as string | undefined;
        if (lpAsset && assetA && assetB) {
          const pair = makePoolPair(assetA, assetB);
          knownPoolLpByPair.set(pair, lpAsset);
          knownPoolPairByLp.set(lpAsset, pair);
        }
      } else if (
        ev.event === "ASSET_ISSUANCE" &&
        (params.asset_events as string | undefined) === "pool_restart"
      ) {
        const txHash = params.tx_hash as string | undefined;
        if (txHash) restartDepositTxHashes.add(txHash);
      } else if (ev.event === "CREDIT" || ev.event === "DEBIT") {
        const lpAsset = params.asset as string | undefined;
        if (lpAsset) creditDebitAssets.add(lpAsset);
      }
    }
    await seedPoolPairsForAssets(db, creditDebitAssets, knownPoolPairByLp);
    const nonPoolAssets = new Set<string>();

    // Header time is authoritative even when a block has no DEX events.
    const blockTime = header.block_time;
    // The checkpoint time describes the Bitcoin block, not whether that block
    // happened to contain one of our selected DEX events. An empty event page
    // still advances the height; writing String(undefined) here made every
    // freshness consumer treat a successful sync as stale until a later busy
    // block happened to repair it.

    const stmts: ((db: D1Database) => D1PreparedStatement)[] = [];
    const pendingPoolBalances: PendingPoolBalances = new Map();
    // A QUEUE per (pair, tx), not a single slot: one routed order can sweep
    // the same pool several times in one transaction (block 963242, tx
    // 3172909 — two POOL_MATCH events, one tx_hash), each preceded by its
    // own POOL_UPDATE. A single slot let the second update clobber the
    // first, handing at least one match a snapshot from the wrong moment
    // and silently corrupting its reserve/price execution context. FIFO
    // pairs each match with the update that described ITS after-state.
    const poolUpdatesByTxPair = new Map<string, PoolReserveState[]>();

    for (const event of events) {
      try {
        const params = event.params;
        const blockIndex = event.block_index ?? (params.block_index as number | undefined) ?? blockIdx;
        // Per-event block_time if available, otherwise fall back to block-level.
        // Some events (ORDER_UPDATE, CANCEL_ORDER, ORDER_EXPIRATION, DISPENSER_UPDATE)
        // don't carry block_time - that's fine, they don't need it for their SQL ops.
        const eventBlockTime = event.block_time ?? (params.block_time as number | undefined) ?? blockTime;

        switch (event.event) {
          case "ORDER_MATCH": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "ORDER_MATCH", reason: "missing_block_time" });
              break;
            }
            // Only insert completed order matches - pending/expired matches
            // produce phantom trades with wrong prices (especially BTC pairs)
            const matchStatus = params.status as string | undefined;
            if (matchStatus && matchStatus !== "completed") {
              break;
            }
            const trade = processOrderMatch(params, blockIndex, eventBlockTime);
            stmts.push(trade.stmt);
            result.trades_inserted++;
            trackTrade(trade);
            break;
          }

          case "ORDER_MATCH_UPDATE": {
            // A match that involves BTC stays pending until its BTCPay confirms,
            // and this event is what reports that it did. The trade belongs to
            // THIS block: it is the one that settled it, it is where Core dates
            // the completed match, and a reorg that drops it drops the trade.
            if (params.status !== "completed") break;
            const matchId = (params.id ?? params.order_match_id) as string | undefined;
            if (!matchId) throw new Error("Completed order match has no id");
            if (!eventBlockTime) throw new Error(`Completed order match has no time: ${matchId}`);
            // The event names the match and nothing more. What was matched never
            // changes, so the current record is safe to read for those fields.
            const match = await fetchCompletedOrderMatch(apiBase, matchId);
            if (!match || !(parseFloat(match.forward_quantity_normalized) > 0) ||
                !(parseFloat(match.backward_quantity_normalized) > 0)) {
              throw new Error(`Cannot verify completed order match: ${matchId}`);
            }
            const trade = processOrderMatch(match as unknown as Record<string, unknown>, blockIndex, eventBlockTime);
            stmts.push(trade.stmt);
            result.trades_inserted++;
            trackTrade(trade);
            break;
          }

          case "OPEN_ORDER": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "OPEN_ORDER", reason: "missing_block_time" });
              break;
            }
            const opened = processOpenOrder(params, blockIndex, eventBlockTime, now);
            if (!opened) break;
            stmts.push(opened.stmt);
            result.orders_upserted++;
            // Deal scoring exists to catch a bargain the moment it is LISTED,
            // but affectedPairs is fed only by the fill handlers — so a rare
            // card listed under fair value in a pair where nothing traded
            // that block (the normal case for collectibles) stayed off
            // /deals until an unrelated fill or the daily sweep found it.
            // The dispenser arm registers its asset on OPEN_DISPENSER for
            // exactly this reason; this is the order-book half of that.
            newOrderPairs.add(opened.pair);
            changedOrderBookPairs.add(opened.pair);
            break;
          }

          case "ORDER_UPDATE": {
            const orderStatus = params.status as string;
            if (typeof orderStatus !== "string") throw new Error("Missing order update status");
            const knownStatus = ["open", "expired", "filled", "cancelled"].includes(orderStatus);
            if (knownStatus) {
              const txHash = params.tx_hash as string;
              if (txHash) changedOrderHashes.add(txHash);
              if (orderStatus === "open" || params.give_remaining != null || params.get_remaining != null) {
                // Current-state quantities may describe a later block. Only use
                // the lookup's immutable divisibility; replay the event's amounts.
                const order = await fetchOrderByHash(apiBase, txHash);
                if (!order || order.tx_hash !== txHash) throw new Error(`Cannot verify order metadata: ${txHash}`);
                const remaining = (key: "give" | "get") => {
                  const raw = params[`${key}_remaining`];
                  const info = order[`${key}_asset_info`];
                  if ((typeof raw !== "number" && typeof raw !== "string") ||
                      String(raw).trim() === "" || !Number.isFinite(Number(raw)) ||
                      typeof info?.divisible !== "boolean") {
                    throw new Error(`Incomplete ${key} remaining in order event: ${txHash}`);
                  }
                  return normalizeRawQuantity(Number(raw), info);
                };
                stmts.push(processOrderPartialFill(txHash, remaining("give"), remaining("get")));
              }
              if (orderStatus === "open") result.orders_upserted++;
              else {
                stmts.push(processOrderClose(params, now, orderStatus));
                result.orders_closed++;
              }
            } else if (orderStatus.toLowerCase().startsWith("invalid")) {
              const txHash = (params.tx_hash ?? params.offer_hash ?? params.order_hash) as string | undefined;
              if (txHash) changedOrderHashes.add(txHash);
              stmts.push(processOrderClose(params, now, "invalid"));
              result.orders_closed++;
            } else throw new Error(`Unknown order update status: ${orderStatus}`);
            break;
          }

          case "ORDER_FILLED": {
            // BTC settlement emits a dedicated status-only event, not ORDER_UPDATE.
            if (params.status !== "filled" || typeof params.tx_hash !== "string") {
              throw new Error("Invalid ORDER_FILLED event");
            }
            changedOrderHashes.add(params.tx_hash);
            stmts.push(processOrderClose(params, now, "filled"));
            result.orders_closed++;
            break;
          }

          case "CANCEL_ORDER": {
            const cancelStatus = params.status as string;
            if (cancelStatus === "valid") {
              const txHash = (params.tx_hash ?? params.offer_hash ?? params.order_hash) as string | undefined;
              if (txHash) changedOrderHashes.add(txHash);
              stmts.push(processOrderClose(params, now, "cancelled"));
              result.orders_closed++;
            }
            break;
          }

          case "ORDER_EXPIRATION": {
            const txHash = (params.tx_hash ?? params.offer_hash ?? params.order_hash) as string | undefined;
            if (txHash) changedOrderHashes.add(txHash);
            stmts.push(processOrderClose(params, now, "expired"));
            result.orders_closed++;
            break;
          }

          case "OPEN_DISPENSER": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "OPEN_DISPENSER", reason: "missing_block_time" });
              break;
            }
            const dispenserStmt = processOpenDispenser(params, blockIndex, eventBlockTime, now);
            if (dispenserStmt) {
              stmts.push(dispenserStmt);
              result.dispensers_upserted++;
              const asset = params.asset as string;
              const longname = extractAssetLongname(params.asset_info);
              if (!affectedDispenseAssets.has(asset) || longname) {
                affectedDispenseAssets.set(asset, longname ?? affectedDispenseAssets.get(asset) ?? null);
              }
            }
            break;
          }

          case "DISPENSER_UPDATE": {
            stmts.push(processDispenserUpdate(params, now));
            result.dispensers_updated++;
            const asset = params.asset as string;
            const longname = extractAssetLongname(params.asset_info);
            if (!affectedDispenseAssets.has(asset) || longname) {
              affectedDispenseAssets.set(asset, longname ?? affectedDispenseAssets.get(asset) ?? null);
            }
            break;
          }

          case "DISPENSE": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "DISPENSE", reason: "missing_block_time" });
              break;
            }
            const dispense = processDispense(params, blockIndex, eventBlockTime);
            stmts.push(dispense.stmt);
            const longname = extractAssetLongname(params.asset_info);
            if (!affectedDispenseAssets.has(dispense.asset) || longname) {
              affectedDispenseAssets.set(dispense.asset, longname ?? affectedDispenseAssets.get(dispense.asset) ?? null);
            }
            result.dispenses_inserted++;
            break;
          }

          case "OPEN_POOL": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "OPEN_POOL", reason: "missing_block_time" });
              break;
            }
            const pool = processOpenPool(params, event.event_index, blockIndex, eventBlockTime);
            if (pool) {
              stmts.push(pool.stmt);
              affectedPools.add(pool.lpAsset);
              knownPoolLpByPair.set(pool.pair, pool.lpAsset);
              knownPoolPairByLp.set(pool.lpAsset, pool.pair);
              result.pools_updated++;
            }
            break;
          }

          case "POOL_UPDATE": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "POOL_UPDATE", reason: "missing_block_time" });
              break;
            }
            const assetA = params.asset_a as string | undefined;
            const assetB = params.asset_b as string | undefined;
            if (!assetA || !assetB) break;
            const pair = makePoolPair(assetA, assetB);
            const lpAsset = knownPoolLpByPair.get(pair) ?? await findPoolLpAsset(db, assetA, assetB);
            if (!lpAsset) break;
            // tx_hash lives on the envelope for this event, not in params —
            // see processPoolUpdate. Resolved once and used for both the row
            // and the key, so they cannot disagree.
            const updateTxHash = (params.tx_hash as string | undefined) ?? event.tx_hash ?? undefined;
            const pool = processPoolUpdate(params, lpAsset, event.event_index, blockIndex, eventBlockTime, updateTxHash);
            if (pool) {
              stmts.push(pool.stmt);
              const updateState = getPoolUpdateState(params);
              const updateKey = poolUpdateKey(pool.pair, updateTxHash);
              if (updateState && updateKey) {
                const queue = poolUpdatesByTxPair.get(updateKey);
                if (queue) queue.push(updateState);
                else poolUpdatesByTxPair.set(updateKey, [updateState]);
              }
              affectedPools.add(pool.lpAsset);
              knownPoolLpByPair.set(pool.pair, pool.lpAsset);
              knownPoolPairByLp.set(pool.lpAsset, pool.pair);
              result.pools_updated++;
            }
            break;
          }

          case "NEW_POOL_DEPOSIT": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "NEW_POOL_DEPOSIT", reason: "missing_block_time" });
              break;
            }
            const assetA = params.asset_a as string | undefined;
            const assetB = params.asset_b as string | undefined;
            const depositStatus = (params.status as string | undefined) ?? "valid";
            if (depositStatus !== "valid") break;
            if (!assetA || !assetB) break;
            const pair = makePoolPair(assetA, assetB);
            const lpAsset = knownPoolLpByPair.get(pair) ?? await findPoolLpAsset(db, assetA, assetB);
            if (!lpAsset) break;
            const deposit = processPoolDeposit(
              params,
              lpAsset,
              event.event_index,
              blockIndex,
              eventBlockTime,
              restartDepositTxHashes.has(params.tx_hash as string)
            );
            if (deposit) {
              stmts.push(deposit.stmt);
              affectedPools.add(deposit.lpAsset);
              result.pool_deposits_inserted++;
            }
            break;
          }

          case "NEW_POOL_WITHDRAWAL": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "NEW_POOL_WITHDRAWAL", reason: "missing_block_time" });
              break;
            }
            const assetA = params.asset_a as string | undefined;
            const assetB = params.asset_b as string | undefined;
            const withdrawalStatus = (params.status as string | undefined) ?? "valid";
            if (withdrawalStatus !== "valid") break;
            if (!assetA || !assetB) break;
            const pair = makePoolPair(assetA, assetB);
            const lpAsset = knownPoolLpByPair.get(pair) ?? await findPoolLpAsset(db, assetA, assetB);
            if (!lpAsset) break;
            const withdrawal = processPoolWithdrawal(params, lpAsset, event.event_index, blockIndex, eventBlockTime);
            if (withdrawal) {
              stmts.push(withdrawal.stmt);
              affectedPools.add(withdrawal.lpAsset);
              result.pool_withdrawals_inserted++;
            }
            break;
          }

          case "POOL_MATCH": {
            if (!eventBlockTime) {
              logError("BLOCK_EVENT_SKIPPED", { block_index: blockIdx, event: "POOL_MATCH", reason: "missing_block_time" });
              break;
            }
            const assetA = params.asset_a as string | undefined;
            const assetB = params.asset_b as string | undefined;
            const poolMatchStatus = (params.status as string | undefined) ?? "valid";
            if (poolMatchStatus !== "valid" && poolMatchStatus !== "completed") break;
            if (!assetA || !assetB) break;
            const pair = makePoolPair(assetA, assetB);
            const lpAsset = knownPoolLpByPair.get(pair) ?? await findPoolLpAsset(db, assetA, assetB);
            if (!lpAsset) break;
            const updateKey = poolUpdateKey(pair, params.tx_hash as string | undefined);
            // shift(), not get(): consume this match's own snapshot so the
            // next same-tx match reads the next one instead of this one.
            const executionContext = computePoolMatchExecutionContext(
              params,
              updateKey ? poolUpdatesByTxPair.get(updateKey)?.shift() ?? null : null
            );
            const match = processPoolMatch(
              params,
              lpAsset,
              event.event_index,
              blockIndex,
              eventBlockTime,
              executionContext
            );
            if (match) {
              stmts.push(match.stmt);
              affectedPools.add(match.lpAsset);
              const trade = processPoolTrade(params, match.lpAsset, event.event_index, blockIndex, eventBlockTime);
              if (trade) {
                stmts.push(trade.stmt);
                result.trades_inserted++;
                trackTrade(trade);
              }
              result.pool_fee_accruals_inserted += await allocatePoolFees(
                db,
                stmts,
                pendingPoolBalances,
                {
                  txHash: params.tx_hash as string,
                  orderTxHash: (params.order_tx_hash as string | undefined) ?? null,
                  eventIndex: event.event_index,
                  blockIndex,
                  blockTime: eventBlockTime,
                  lpAsset: match.lpAsset,
                  pair: match.pair,
                  feeAsset: params.backward_asset as string,
                  feeQuantityRaw: parseQuantity(params.fee_quantity),
                  feeQuantity: eventQuantity(params, "fee_quantity_normalized", "fee_quantity", "backward_asset_info"),
                },
                appliedPoolBalances,
              );
              result.pool_matches_inserted++;
            }
            break;
          }

          case "CREDIT":
          case "DEBIT": {
            if (!eventBlockTime) break;
            const lpAsset = params.asset as string | undefined;
            if (!lpAsset) break;

            if (nonPoolAssets.has(lpAsset)) break;
            const pair = knownPoolPairByLp.get(lpAsset) ?? await findPoolPairByLpAsset(db, lpAsset);
            if (!pair) {
              nonPoolAssets.add(lpAsset);
              break;
            }

            knownPoolPairByLp.set(lpAsset, pair);
            affectedPools.add(lpAsset);
            addCreditDebitLpDelta(stmts, pendingPoolBalances, {
              event: event.event,
              txHash: event.tx_hash,
              params,
              eventIndex: event.event_index,
              blockIndex,
              blockTime: eventBlockTime,
              lpAsset,
              pair,
            });
            break;
          }

          case "SEND":
          case "ENHANCED_SEND":
          case "MPMA_SEND": {
            if (!eventBlockTime) break;
            const sendStatus = params.status as string;
            if (sendStatus !== "valid") break;
            const sendAsset = params.asset as string;
            const sendSource = params.source as string;
            const sendDest = params.destination as string;
            const sendQty = params.quantity as number;
            const sendTxHash = params.tx_hash as string;
            if (sendAsset && sendSource && sendDest && sendTxHash) {
              stmts.push((db: D1Database) =>
                db.prepare(
                  `INSERT OR IGNORE INTO sends (tx_hash, asset, source, destination, quantity, block_index, block_time) VALUES (?, ?, ?, ?, ?, ?, ?)`
                ).bind(sendTxHash, sendAsset, sendSource, sendDest, sendQty ?? 0, blockIndex, eventBlockTime)
              );
              result.sends_inserted++;

            }
            break;
          }
        }
      } catch (e) {
        logError("BLOCK_EVENT_PROCESSING_FAILED", {
          block_index: blockIdx,
          event: event.event,
          event_index: event.event_index,
          error: e,
        });
        // Never advance the block checkpoint past a relevant event we failed
        // to understand. Retrying an idempotent block is recoverable; silently
        // omitting an order, fill, dispense, or pool mutation is not.
        throw e;
      }
    }

    if (pendingPoolBalances.size > 0 && blockTime) {
      await addBalanceSnapshots(db, stmts, pendingPoolBalances, blockIdx, blockTime, appliedPoolBalances);
    }

    // Reject a chain change while fetching/composing this block, before writes.
    if (!sameBlockIdentity(header, await fetchBlockInfo(apiBase, blockIdx))) {
      throw new Error(`Block ${blockIdx} changed while fetching events`);
    }
    const parent = expectedPreviousHash ? await fetchBlockInfo(apiBase, blockIdx - 1) : null;
    if (expectedPreviousHash && (header.previous_block_hash !== expectedPreviousHash || parent?.block_hash !== expectedPreviousHash
      || (previousIdentity && parent && !sameBlockIdentity(previousIdentity,parent)))) {
      throw new Error(`Applied chain changed before block ${blockIdx}`);
    }
    // Resolve pairs for updated/closed orders so post-processing can scope
    // updateOrderBookStats to touched pairs rather than scanning the full book.
    if (changedOrderHashes.size > 0) {
      const hashes = [...changedOrderHashes];
      for (let i = 0; i < hashes.length; i += 95) {
        const chunk = hashes.slice(i, i + 95);
        const ph = chunk.map(() => "?").join(",");
        const resolved = await db
          .prepare(`SELECT DISTINCT pair FROM orders WHERE tx_hash IN (${ph})`)
          .bind(...chunk)
          .all<{ pair: string }>();
        for (const r of resolved.results) changedOrderBookPairs.add(r.pair);
      }
      changedOrderHashes.clear();
    }

    const checkpoint = { ...header, block_index: blockIdx };
    const postprocess: PostprocessPlan = {
      pairs: [...affectedPairs], assets: [...affectedDispenseAssets], orderPairs: [...newOrderPairs],
      orderBookPairs: needsGlobalOrderBookRefresh ? undefined : [...changedOrderBookPairs],
      pools: [...affectedPools],
      ordersChanged: !!previousPostprocess?.ordersChanged || result.orders_upserted > 0 || result.orders_closed > 0,
      listingsClosed: !!previousPostprocess?.listingsClosed || result.orders_closed > 0 || result.dispensers_updated > 0,
    };
    await db.prepare(`INSERT INTO indexer_state(key, value) VALUES ('pending_block', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(checkpoint)).run();

    // Execute all statements for this block in batches
    if (stmts.length > 0) {
      try {
        await writeWithUndo(db, stmts.map((fn) => ({ statement: fn(db), block: blockIdx })));
      } catch (e) {
        logError("BLOCK_BATCH_FAILED", {
          block_index: blockIdx,
          events: events.map((ev) => ev.event),
          error: e,
        });
        throw e;
      }
    }

    // All outputs/assets in each transaction are now present. Retry after any
    // interruption before advancing the checkpoint; never allocate per event/page.
    if (events.some(event => event.event === "DISPENSE")) {
      await accountDispensesInBlock(db, blockIdx);
    }

    // Height, hash and time describe the same applied block, even if this
    // invocation dies before the next block or post-processing.
    await db.batch([
      ...checkpointStatements(db, checkpoint),
      db.prepare(`DELETE FROM indexer_state WHERE key = 'pending_block'`),
      ...(postprocess.pairs.length || postprocess.assets.length || postprocess.pools.length ||
          postprocess.orderPairs.length || postprocess.ordersChanged || postprocess.listingsClosed ? [
        db.prepare(`INSERT INTO indexer_state(key, value) VALUES ('pending_postprocess', ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(JSON.stringify(postprocess)),
      ] : []),
    ]);

    await pruneUndo(db, blockIdx);
    lastBlock = blockIdx;
    expectedPreviousHash = header.block_hash;
    previousIdentity = header;
    result.blocks_processed++;
  }

  // Post-processing: aggregate candles + update stats for affected pairs
  for (const [pair, info] of affectedPairs) {
    await aggregateCandlesForPair(db, pair, info.earliestTime);
    await updatePairStats(db, pair, info.base, info.quote, info.baseLongname, info.quoteLongname);
  }

  // Post-processing: update dispenser stats for affected assets
  for (const [asset, longname] of affectedDispenseAssets) {
    await updateDispenserStats(db, asset, longname);
  }

  for (const lpAsset of affectedPools) {
    await rebuildPoolFromHistory(db, lpAsset);
    await refreshPoolFeeTotals(db, lpAsset);
  }

  // Update order book stats for pairs with changed orders
  if (previousPostprocess?.ordersChanged || result.orders_upserted > 0 || result.orders_closed > 0) {
    if (needsGlobalOrderBookRefresh) {
      await updateOrderBookStats(db, now);
    } else {
      await updateOrderBookStats(db, now, [...changedOrderBookPairs]);
    }
  }

  // Incremental deal scoring for affected orders/dispensers. Fills AND fresh
  // listings: scoreNewOrders scores all open sells for a pair, so a pair
  // qualifies when either its book or its tape moved.
  if (affectedPairs.size > 0 || newOrderPairs.size > 0 || affectedDispenseAssets.size > 0 ||
      previousPostprocess?.listingsClosed || result.orders_closed > 0 || result.dispensers_updated > 0) {
    try {
      const orderPairs = [...new Set([...affectedPairs.keys(), ...newOrderPairs])];
      const dispAssets = [...affectedDispenseAssets.keys()];
      const [orderDeals, dispDeals] = await Promise.all([
        orderPairs.length > 0 ? scoreNewOrders(db, orderPairs) : 0,
        dispAssets.length > 0 ? scoreNewDispensers(db, dispAssets) : 0,
      ]);
      // Prune closed listings
      if (previousPostprocess?.listingsClosed || result.orders_closed > 0 || result.dispensers_updated > 0) {
        await pruneClosedDeals(db);
      }
      if (orderDeals > 0 || dispDeals > 0) {
        logInfo("DEAL_SCORES_UPDATED", { orders: orderDeals, dispensers: dispDeals });
      }
    } catch (e) {
      logError("DEAL_SCORE_UPDATE_FAILED", { error: e });
    }
  }

  // Save run time plus a transition-only caught-up flag. last_run_time already
  // existed; indexer_caught_up changes only when lag state changes, not on
  // every cron, event, trade, or pair.
  const finalizeStmts: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO indexer_state (key, value) VALUES ('last_run_time', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`
    ).bind(String(now)),
    db.prepare(
      `INSERT INTO indexer_state (key, value) VALUES ('indexer_caught_up', ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value
       WHERE value != excluded.value`
    ).bind(lastBlock === currentBlock.block_index ? "1" : "0"),
  ];
  if (previousPostprocess !== null || result.blocks_processed > 0) {
    finalizeStmts.unshift(
      db.prepare(`DELETE FROM indexer_state WHERE key = 'pending_postprocess'`)
    );
  }
  await db.batch(finalizeStmts);

  if (result.blocks_processed > 0) {
    await prunePoolBalanceSnapshots(db, lastBlock);
  }

  result.last_block = lastBlock;
  return result;

  } finally {
    // Always release our owned advisory lease, even on error
    await lease?.release();
  }
}
