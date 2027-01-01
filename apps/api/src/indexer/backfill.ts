import { freshCounterpartyUrl } from "../lib/fresh-read";
import { discard } from "../lib/net";
import { observeProtocolHeaders, throwIfProtocolBlocking } from "../lib/protocol-status";
import { normalizeOrderMatch, NormalizedTrade, normalizeDispensePrice, normalizeDispenser, normalizePoolMatch, buildDispenserUpsertStmt } from "./normalize";
import { fetchOrderMatches, fetchDispenses, fetchDispensers } from "../lib/counterparty";
import { API_TIMEOUT_MS } from "../lib/constants";
import { batchExec } from "../lib/batch";
import { logError } from "../lib/log";
import { bulkAggregateCandlesForPairs } from "./aggregate";
import { bulkUpdatePairStats } from "./stats";
import { deleteState, getState, setState } from "./state";

const BATCH_SIZE = 200;
const DEFAULT_MAX_PAGES = 20;
const REPAIR_PAIRS_KEY = "trade_repair_pairs";
const REPAIR_CURSOR_KEY = "trade_repair_cursor";

interface BackfillResult {
  type: "trades" | "dispenses" | "dispensers" | "pool_trades";
  inserted: number;
  pages: number;
  done: boolean;
  total: number;
  progress: string;
}

/**
 * Bring `trades` in line with the completed matches Counterparty holds, newest
 * first: adds any that were never recorded and corrects the price and volume of
 * those stored from a rounded price. Rows keep their id. Walk it with the cursor
 * it returns; `from_block` of the last page says how far back a call reached.
 *
 * Candles and stats of the pairs it changed are rebuilt before it returns. The
 * pairs are noted before their trades are written, so an interrupted call is
 * finished by the next one whichever page that one reads.
 */
export async function repairOrderTrades(
  db: D1Database,
  apiBase: string,
  maxPages: number = DEFAULT_MAX_PAGES,
  startCursor: string | null = null
): Promise<{
  inserted: number; corrected: number; pages: number; pairs: number;
  from_block: number | null; next_cursor: string | null; done: boolean;
}> {
  // Blocks past the checkpoint are block sync's to record. Taken from here, a
  // trade could outlive a reorg that nothing in this database would notice.
  const checkpoint = Number(await getState(db, "last_block_index") ?? Number.NaN);
  if (!Number.isSafeInteger(checkpoint)) throw new Error("No block checkpoint to repair up to");

  const pending = await getState(db, REPAIR_PAIRS_KEY);
  const changedPairs = new Set<string>(pending ? JSON.parse(pending) as string[] : []);
  let cursor = startCursor;
  let inserted = 0;
  let corrected = 0;
  let pages = 0;
  let fromBlock: number | null = null;

  while (pages < maxPages) {
    const { matches, nextCursor } = await fetchOrderMatches(apiBase, cursor, BATCH_SIZE);
    pages++;
    const trades = matches.filter((m) => m.block_index <= checkpoint).map(normalizeOrderMatch);
    if (matches.length > 0) fromBlock = matches[matches.length - 1].block_index;

    const stored = await db
      .prepare(`SELECT match_id, price, amount, volume FROM trades WHERE match_id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(trades.map((t) => t.match_id)))
      .all<{ match_id: string; price: number; amount: number; volume: number }>();
    const byId = new Map(stored.results.map((row) => [row.match_id, row]));
    const changes = trades.filter((t) => {
      const row = byId.get(t.match_id);
      return !row || row.price !== t.price || row.amount !== t.amount || row.volume !== t.volume;
    });

    if (changes.length > 0) {
      for (const t of changes) {
        changedPairs.add(t.pair);
        if (byId.has(t.match_id)) corrected++;
        else inserted++;
      }
      await setState(db, REPAIR_PAIRS_KEY, JSON.stringify([...changedPairs]));
      await batchExec(db, changes.map((t) =>
        db
          .prepare(
            `INSERT INTO trades
             (match_id, pair, base_asset, quote_asset, block_index, block_time,
              price, amount, volume, side, maker, taker, tx0_hash, tx1_hash)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (match_id) DO UPDATE SET
               price = excluded.price, amount = excluded.amount, volume = excluded.volume`
          )
          .bind(
            t.match_id, t.pair, t.base_asset, t.quote_asset,
            t.block_index, t.block_time, t.price, t.amount, t.volume,
            t.side, t.maker, t.taker, t.tx0_hash, t.tx1_hash
          )
      ));
    }

    cursor = nextCursor;
    if (!cursor || matches.length === 0) { cursor = null; break; }
  }

  if (changedPairs.size > 0) await rebuildPairs(db, [...changedPairs]);
  await deleteState(db, REPAIR_PAIRS_KEY);

  return {
    inserted, corrected, pages, pairs: changedPairs.size,
    from_block: fromBlock, next_cursor: cursor, done: cursor === null,
  };
}

/**
 * Advance the history repair somebody asked for, if there is one: its progress is
 * the `trade_repair_cursor` state row, which begins as `start` (the newest match),
 * ends as `pools` (fills from our own pool_matches), and goes when those are done.
 */
export async function continueTradeRepair(db: D1Database, apiBase: string, maxPages: number = DEFAULT_MAX_PAGES) {
  const cursor = await getState(db, REPAIR_CURSOR_KEY);
  if (cursor === null) return null;
  if (cursor === "pools") {
    const pools = await backfillPoolTradesFromIndexedMatches(db);
    if (pools.affected_pairs.length > 0) await rebuildPairs(db, pools.affected_pairs);
    if (pools.done) await deleteState(db, REPAIR_CURSOR_KEY);
    return { pool_trades: pools.inserted, pairs: pools.affected_pairs.length, done: pools.done };
  }
  const result = await repairOrderTrades(db, apiBase, maxPages, cursor === "start" ? null : cursor);
  await setState(db, REPAIR_CURSOR_KEY, result.next_cursor ?? "pools");
  return result;
}

/** Rebuild the candles and stats of pairs whose trades changed out of order. */
async function rebuildPairs(db: D1Database, pairs: string[]): Promise<void> {
  const rows = await db
    .prepare(
      `SELECT DISTINCT pair, base_asset, quote_asset FROM trades
       WHERE pair IN (SELECT value FROM json_each(?))`
    )
    .bind(JSON.stringify(pairs))
    .all<{ pair: string; base_asset: string; quote_asset: string }>();
  await batchExec(db, rows.results.map((row) =>
    db
      .prepare(`INSERT OR IGNORE INTO pair_stats (pair, base_asset, quote_asset) VALUES (?, ?, ?)`)
      .bind(row.pair, row.base_asset, row.quote_asset)
  ));
  await bulkAggregateCandlesForPairs(db, rows.results.map((row) => row.pair));
  await bulkUpdatePairStats(db, rows.results);
}

/** Pool fills that have no trade, or one that does not say what the fill did. */
const POOL_TRADES_TO_WRITE = `
       FROM pool_matches pm
       LEFT JOIN trades t ON t.match_id = 'pool:' || pm.event_index
       WHERE pm.status IN ('valid', 'completed')
         AND pm.forward_quantity > 0 AND pm.backward_quantity > 0 AND (
         t.match_id IS NULL
         OR ABS(t.volume - CASE WHEN t.quote_asset = pm.forward_asset THEN pm.forward_quantity ELSE pm.backward_quantity END) > 5e-9
         OR ABS(t.price * t.amount - t.volume) > 1e-9 * t.volume)`;

export async function backfillPoolTradesFromIndexedMatches(
  db: D1Database,
  limit: number = 500
): Promise<BackfillResult & { affected_pairs: string[] }> {
  const rows = await db
    .prepare(
      `SELECT pm.event_index, pm.tx_hash, pm.order_tx_hash, pm.source, pm.lp_asset,
              pm.forward_asset, pm.backward_asset, pm.forward_quantity, pm.backward_quantity,
              pm.block_index, pm.block_time
       ${POOL_TRADES_TO_WRITE}
       ORDER BY pm.event_index ASC
       LIMIT ?`
    )
    .bind(limit)
    .all<{
      event_index: number;
      tx_hash: string;
      order_tx_hash: string | null;
      source: string;
      lp_asset: string;
      forward_asset: string;
      backward_asset: string;
      forward_quantity: number;
      backward_quantity: number;
      block_index: number;
      block_time: number;
    }>();

  const trades = rows.results.map((row) =>
    normalizePoolMatch({
      event_index: row.event_index,
      tx_hash: row.tx_hash,
      order_tx_hash: row.order_tx_hash,
      source: row.source,
      lp_asset: row.lp_asset,
      forward_asset: row.forward_asset,
      backward_asset: row.backward_asset,
      forward_quantity_normalized: String(row.forward_quantity),
      backward_quantity_normalized: String(row.backward_quantity),
      block_index: row.block_index,
      block_time: row.block_time,
    })
  );

  let inserted = 0;
  if (trades.length > 0) {
    const results = await batchExec(db, trades.map((t) =>
      db
        .prepare(
          `INSERT INTO trades
           (match_id, pair, base_asset, quote_asset, block_index, block_time,
            price, amount, volume, side, maker, taker, tx0_hash, tx1_hash,
            source_type, lp_asset, order_tx_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (match_id) DO UPDATE SET
             price = excluded.price, amount = excluded.amount, volume = excluded.volume`
        )
        .bind(
          t.match_id, t.pair, t.base_asset, t.quote_asset,
          t.block_index, t.block_time, t.price, t.amount, t.volume,
          t.side, t.maker, t.taker, t.tx0_hash, t.tx1_hash,
          t.source_type, t.lp_asset, t.order_tx_hash
        )
    ));
    for (const r of results) {
      if (r.meta.changes > 0) inserted++;
    }
  }

  const remaining = await db
    .prepare(
      `SELECT COUNT(*) AS cnt ${POOL_TRADES_TO_WRITE}`
    )
    .first<{ cnt: number }>();

  return {
    type: "pool_trades",
    inserted,
    pages: rows.results.length > 0 ? 1 : 0,
    done: (remaining?.cnt ?? 0) === 0,
    total: rows.results.length + (remaining?.cnt ?? 0),
    progress: (remaining?.cnt ?? 0) === 0 ? "100.0" : "0.0",
    affected_pairs: [...new Set(trades.map((t) => t.pair))],
  };
}

/**
 * Backfill trades using cursor-based pagination.
 * When complete, transitions mode to BACKFILL_DISPENSES.
 */
export async function backfillTrades(
  db: D1Database,
  apiBase: string,
  maxPages: number = DEFAULT_MAX_PAGES
): Promise<BackfillResult> {
  let cursor = await getState(db, "trade_backfill_cursor");
  const totalStr = await getState(db, "trade_backfill_total");

  let total: number;
  if (totalStr != null) {
    total = parseInt(totalStr, 10);
  } else {
    // Probe for total count (for progress tracking)
    const probeUrl = new URL(`${apiBase}/order_matches`);
    probeUrl.searchParams.set("status", "completed");
    probeUrl.searchParams.set("limit", "1");
    const probeRes = await fetch(freshCounterpartyUrl(probeUrl.toString()), { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    observeProtocolHeaders(probeRes);
    if (!probeRes.ok) {
      await throwIfProtocolBlocking(probeRes);
      await discard(probeRes);
      throw new Error(`Counterparty API probe error: ${probeRes.status} ${probeRes.statusText}`);
    }
    const probeData: { result_count: number } = await probeRes.json();
    total = probeData.result_count;
    await setState(db, "trade_backfill_total", String(total));
  }

  let totalInserted = 0;
  let pages = 0;

  while (pages < maxPages) {
    const { matches, nextCursor } = await fetchOrderMatches(
      apiBase,
      cursor,
      BATCH_SIZE
    );

    if (matches.length === 0) {
      cursor = null;
      break;
    }

    const trades: NormalizedTrade[] = [];
    for (const match of matches) {
      try {
        trades.push(normalizeOrderMatch(match));
      } catch (e) {
        logError("ORDER_MATCH_NORMALIZATION_FAILED", { match_id: match.id, error: e });
      }
    }

    if (trades.length > 0) {
      const stmts = trades.map((t) =>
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
          )
      );

      const results = await batchExec(db, stmts);
      for (const r of results) {
        if (r.meta.changes > 0) totalInserted++;
      }
    }

    cursor = nextCursor;
    pages++;

    if (cursor) {
      await setState(db, "trade_backfill_cursor", cursor);
    } else {
      break;
    }
  }

  const done = !cursor;

  if (done) {
    await db.batch([
      db.prepare(`DELETE FROM indexer_state WHERE key = 'trade_backfill_cursor'`),
      db.prepare(`DELETE FROM indexer_state WHERE key = 'trade_backfill_total'`),
      db.prepare(
        `INSERT INTO indexer_state (key, value) VALUES ('indexer_mode', 'BACKFILL_DISPENSES')
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`
      ),
    ]);
  }

  // Estimate progress from inserted count
  const insertedSoFar = await db
    .prepare(`SELECT COUNT(*) as cnt FROM trades`)
    .first<{ cnt: number }>();
  const progress = total > 0
    ? ((insertedSoFar?.cnt ?? 0) / total) * 100
    : 100;

  return {
    type: "trades",
    inserted: totalInserted,
    pages,
    done,
    total,
    progress: progress.toFixed(1),
  };
}

/**
 * Backfill dispenses using cursor-based pagination.
 * When complete, transitions mode to SNAPSHOT_SYNC.
 */
export async function backfillDispenses(
  db: D1Database,
  apiBase: string,
  maxPages: number = DEFAULT_MAX_PAGES
): Promise<BackfillResult> {
  let cursor = await getState(db, "dispense_backfill_cursor");
  const totalStr = await getState(db, "dispense_backfill_total");

  let total: number;
  if (totalStr != null) {
    total = parseInt(totalStr, 10);
  } else {
    // Probe for total count
    const probeUrl = new URL(`${apiBase}/dispenses`);
    probeUrl.searchParams.set("limit", "1");
    const probeRes = await fetch(freshCounterpartyUrl(probeUrl.toString()), { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    observeProtocolHeaders(probeRes);
    if (!probeRes.ok) {
      await throwIfProtocolBlocking(probeRes);
      await discard(probeRes);
      throw new Error(`Counterparty API probe error: ${probeRes.status} ${probeRes.statusText}`);
    }
    const probeData: { result_count: number } = await probeRes.json();
    total = probeData.result_count;
    await setState(db, "dispense_backfill_total", String(total));
  }

  let totalInserted = 0;
  let pages = 0;

  while (pages < maxPages) {
    const { dispenses, nextCursor } = await fetchDispenses(
      apiBase,
      cursor,
      BATCH_SIZE
    );

    if (dispenses.length === 0) {
      cursor = null;
      break;
    }

    const normalized = dispenses.map((d) => {
      const qty = parseFloat(d.dispense_quantity_normalized);
      const btc = parseFloat(d.btc_amount_normalized);
      return { ...d, dispense_quantity: qty, btc_amount: btc, price: normalizeDispensePrice(qty, btc) };
    });

    if (normalized.length > 0) {
      const stmts = normalized.map((d) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO dispenses
             (tx_hash, dispense_index, asset, block_index, block_time,
              source, destination, dispense_quantity, btc_amount, price, dispenser_tx_hash)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            d.tx_hash, d.dispense_index, d.asset,
            d.block_index, d.block_time, d.source, d.destination,
            d.dispense_quantity, d.btc_amount, d.price, d.dispenser_tx_hash
          )
      );

      const results = await batchExec(db, stmts);
      for (const r of results) {
        if (r.meta.changes > 0) totalInserted++;
      }
    }

    cursor = nextCursor;
    pages++;

    if (cursor) {
      await setState(db, "dispense_backfill_cursor", cursor);
    } else {
      break;
    }
  }

  const done = !cursor;

  if (done) {
    await db.batch([
      db.prepare(`DELETE FROM indexer_state WHERE key = 'dispense_backfill_cursor'`),
      db.prepare(`DELETE FROM indexer_state WHERE key = 'dispense_backfill_total'`),
      db.prepare(
        `INSERT INTO indexer_state (key, value) VALUES ('indexer_mode', 'BACKFILL_DISPENSERS')
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`
      ),
    ]);
  }

  // Estimate progress from inserted count
  const insertedSoFar = await db
    .prepare(`SELECT COUNT(*) as cnt FROM dispenses`)
    .first<{ cnt: number }>();
  const progress = total > 0
    ? ((insertedSoFar?.cnt ?? 0) / total) * 100
    : 100;

  return {
    type: "dispenses",
    inserted: totalInserted,
    pages,
    done,
    total,
    progress: progress.toFixed(1),
  };
}

/**
 * Backfill ALL dispensers (open, closed, closing) using cursor-based pagination.
 * When complete, transitions mode to SNAPSHOT_SYNC.
 */
export async function backfillDispensers(
  db: D1Database,
  apiBase: string,
  maxPages: number = DEFAULT_MAX_PAGES
): Promise<BackfillResult> {
  let cursor = await getState(db, "dispenser_backfill_cursor");
  const totalStr = await getState(db, "dispenser_backfill_total");

  let total: number;
  if (totalStr != null) {
    total = parseInt(totalStr, 10);
  } else {
    const probeUrl = new URL(`${apiBase}/dispensers`);
    probeUrl.searchParams.set("limit", "1");
    const probeRes = await fetch(freshCounterpartyUrl(probeUrl.toString()), { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    observeProtocolHeaders(probeRes);
    if (!probeRes.ok) {
      await throwIfProtocolBlocking(probeRes);
      await discard(probeRes);
      throw new Error(`Counterparty API probe error: ${probeRes.status} ${probeRes.statusText}`);
    }
    const probeData: { result_count: number } = await probeRes.json();
    total = probeData.result_count;
    await setState(db, "dispenser_backfill_total", String(total));
  }

  let totalInserted = 0;
  let pages = 0;
  const now = Math.floor(Date.now() / 1000);

  while (pages < maxPages) {
    const { dispensers, nextCursor } = await fetchDispensers(
      apiBase,
      null,
      cursor,
      BATCH_SIZE
    );

    if (dispensers.length === 0) {
      cursor = null;
      break;
    }

    const stmts: D1PreparedStatement[] = [];
    for (const raw of dispensers) {
      const d = normalizeDispenser(raw);
      if (!d) continue; // skip oracle dispensers
      stmts.push(buildDispenserUpsertStmt(db, d, now));
    }

    if (stmts.length > 0) {
      const results = await batchExec(db, stmts);
      for (const r of results) {
        if (r.meta.changes > 0) totalInserted++;
      }
    }

    cursor = nextCursor;
    pages++;

    if (cursor) {
      await setState(db, "dispenser_backfill_cursor", cursor);
    } else {
      break;
    }
  }

  const done = !cursor;

  if (done) {
    await db.batch([
      db.prepare(`DELETE FROM indexer_state WHERE key = 'dispenser_backfill_cursor'`),
      db.prepare(`DELETE FROM indexer_state WHERE key = 'dispenser_backfill_total'`),
      db.prepare(
        `INSERT INTO indexer_state (key, value) VALUES ('indexer_mode', 'SNAPSHOT_SYNC')
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`
      ),
    ]);
  }

  const insertedSoFar = await db
    .prepare(`SELECT COUNT(*) as cnt FROM dispensers`)
    .first<{ cnt: number }>();
  const progress = total > 0
    ? ((insertedSoFar?.cnt ?? 0) / total) * 100
    : 100;

  return {
    type: "dispensers",
    inserted: totalInserted,
    pages,
    done,
    total,
    progress: progress.toFixed(1),
  };
}
