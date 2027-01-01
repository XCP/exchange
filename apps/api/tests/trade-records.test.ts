import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { aggregateCandlesForPair } from "../src/indexer/aggregate";
import { fetchOrderMatches } from "../src/lib/counterparty";
import { backfillPoolTradesFromIndexedMatches, continueTradeRepair, repairOrderTrades } from "../src/indexer/backfill";
import { checkpointStatements } from "../src/indexer/block-checkpoint";
import { normalizeOrderMatch, normalizePoolMatch } from "../src/indexer/normalize";
import { resetUndoBaseline } from "../src/indexer/reorg-undo";
import { ensureStartCheckpoint, runSnapshotStep } from "../src/indexer/snapshot";
import { syncBlocks } from "../src/indexer/sync-block";
import type { OrderMatch } from "../src/lib/counterparty";

const API = "https://core.test";
const T0 = 1_795_935_985;

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort()) {
    try { sqlite.exec(readFileSync(`migrations/${file}`, "utf8")); }
    catch (error) {
      // Known: see KNOWN_REPLAY_BREAKS in query-plans.test.ts.
      if (!/duplicate column name: reserve_a_before/.test(String(error))) throw error;
    }
  }
  let fail: (sql: string) => boolean = () => false;
  class Statement {
    values: unknown[] = [];
    constructor(readonly sql: string) {}
    bind(...values: unknown[]) { this.values = values; return this; }
    async all() { return { results: sqlite.prepare(this.sql).all(...(this.values as never[])) }; }
    async first() { return sqlite.prepare(this.sql).get(...(this.values as never[])) ?? null; }
    async run() {
      if (fail(this.sql)) throw new Error("Injected write failure");
      const result = sqlite.prepare(this.sql).run(...(this.values as never[]));
      return { success: true, meta: { changes: Number(result.changes) }, results: [] };
    }
  }
  const db = {
    prepare: (sql: string) => new Statement(sql),
    async batch(statements: Statement[]) {
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const s of statements) results.push(/^\s*(SELECT|WITH)\b/i.test(s.sql) ? await s.all() : await s.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  } as unknown as D1Database;
  return {
    sqlite, db,
    fail: (f: typeof fail) => { fail = f; },
    rows: (sql: string) => JSON.parse(JSON.stringify(sqlite.prepare(sql).all())) as Record<string, unknown>[],
    state: (key: string) => (sqlite.prepare("SELECT value FROM indexer_state WHERE key = ?").get(key) as { value: string } | undefined)?.value,
  };
}
type Harness = ReturnType<typeof fixture>;

async function rejects(run: Promise<unknown>, text: string) {
  const failure = await run.then(() => null, (error: unknown) => String(error));
  assert.ok(failure?.includes(text), failure ?? `Expected failure: ${text}`);
}

const hash = (height: number, branch: string) => branch.repeat(60) + String(height).padStart(4, "0");
const block = (height: number, branch = "a", parent = branch) => ({
  block_index: height, block_hash: hash(height, branch), previous_block_hash: hash(height - 1, parent),
  ledger_hash: branch.repeat(64), messages_hash: branch.repeat(64), block_time: T0 + height * 600,
});

/** A node that answers from a height to branch map, its events, and its matches. */
async function withNode<T>(
  node: { tip: number; branch?: (height: number) => string; events?: Record<number, unknown[]>; matches?: OrderMatch[] },
  run: () => Promise<T>,
): Promise<T> {
  const original = globalThis.fetch;
  const at = (height: number) => block(height, node.branch?.(height) ?? "a", node.branch?.(height - 1) ?? "a");
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = url.pathname;
    if (path.endsWith("/matches")) {
      const order = path.split("/")[2];
      const found = (node.matches ?? []).filter((m) => m.tx0_hash === order || m.tx1_hash === order)
        .filter((m) => m.status === (url.searchParams.get("status") ?? m.status));
      return Response.json({ result: found, next_cursor: null });
    }
    if (path.endsWith("/order_matches")) return Response.json({ result: node.matches ?? [], next_cursor: null, result_count: (node.matches ?? []).length });
    if (path.endsWith("/orders") || path.endsWith("/dispensers")) return Response.json({ result: [], next_cursor: null });
    if (path.endsWith("/events")) {
      const wanted = new Set(url.searchParams.get("event_name")?.split(","));
      const events = (node.events?.[Number(path.split("/")[2])] ?? []) as { event: string }[];
      return Response.json({ result: events.filter((e) => wanted.has(e.event)), next_cursor: null });
    }
    return Response.json({ result: at(path.endsWith("/last") ? node.tip : Number(path.split("/")[2])) });
  }) as typeof fetch;
  try { return await run(); } finally { globalThis.fetch = original; }
}

async function following(h: Harness, height: number) {
  for (let i = Math.max(1, height - 3); i <= height; i++) await h.db.batch(checkpointStatements(h.db, block(i)));
  h.sqlite.exec("INSERT OR REPLACE INTO indexer_state VALUES ('indexer_mode', 'FOLLOWING')");
}

// The real match 15781810..._9bbdd567...: matched in block 978035, paid in 978036.
const TX0 = "15781810618074a3d77ce39ae8af178f14d458ae277f7cd8190152e3ef1d921e";
const TX1 = "9bbdd56748c73db24caa770f3d224b53af0e0422383959d3e27f9f53416ea38c";
const paidMatch = {
  id: `${TX0}_${TX1}`, tx0_hash: TX0, tx1_hash: TX1, tx0_address: "buyer", tx1_address: "seller",
  forward_asset: "BTC", backward_asset: "XCP", forward_quantity: 276000, backward_quantity: 4600000000,
  forward_quantity_normalized: "0.00276000", backward_quantity_normalized: "46.00000000",
  block_index: 11, block_time: block(11).block_time, status: "completed",
} as OrderMatch;
// As the node sends them: the update carries the id and status, and nothing else.
const matched = { event: "ORDER_MATCH", event_index: 1, tx_hash: TX1, params: { ...paidMatch, status: "pending", block_index: 10, block_time: block(10).block_time } };
const settled = { event: "ORDER_MATCH_UPDATE", event_index: 2, tx_hash: "btcpay", params: { id: paidMatch.id, order_match_id: paidMatch.id, status: "completed" } };
const expired = { event: "ORDER_MATCH_UPDATE", event_index: 3, tx_hash: null, params: { id: "x_y", order_match_id: "x_y", status: "expired" } };

test("a match paid in BTC is recorded once, in the block its payment confirmed", async () => {
  const h = fixture(); await following(h, 9);
  const node = { tip: 11, events: { 10: [matched], 11: [settled, expired] }, matches: [paidMatch] };
  await withNode({ ...node, tip: 10 }, () => syncBlocks(h.db, API));
  assert.deepEqual(h.rows("SELECT * FROM trades"), [], "a pending match is not a trade");
  await withNode(node, () => syncBlocks(h.db, API));
  const recorded = h.rows("SELECT match_id, pair, block_index, block_time, price, amount, volume, side, maker, taker FROM trades");
  assert.deepEqual(recorded, [{
    match_id: paidMatch.id, pair: "XCP_BTC", block_index: 11, block_time: block(11).block_time,
    price: 0.00006, amount: 46, volume: 0.00276, side: "sell", maker: "buyer", taker: "seller",
  }]);
  assert.equal(h.rows("SELECT * FROM candles WHERE pair = 'XCP_BTC'").length, 6);
  assert.deepEqual(h.rows("SELECT total_volume, total_trade_count FROM pair_stats WHERE pair = 'XCP_BTC'"), [{ total_volume: 0.00276, total_trade_count: 1 }]);

  // Replaying the settlement adds nothing.
  await h.db.batch(checkpointStatements(h.db, block(10)));
  await withNode(node, () => syncBlocks(h.db, API));
  assert.deepEqual(h.rows("SELECT match_id, pair, block_index, block_time, price, amount, volume, side, maker, taker FROM trades"), recorded);
  h.sqlite.close();
});

test("a settlement that cannot be looked up holds the block instead of losing the trade", async () => {
  const h = fixture(); await following(h, 10);
  await rejects(withNode({ tip: 11, events: { 11: [settled] } }, () => syncBlocks(h.db, API)), "Cannot verify completed order match");
  assert.equal(h.state("last_block_index"), "10");
  await withNode({ tip: 11, events: { 11: [settled] }, matches: [paidMatch] }, () => syncBlocks(h.db, API));
  assert.equal(h.rows("SELECT * FROM trades").length, 1);
  h.sqlite.close();
});

test("a reorg that drops the payment drops its trade, and a later payment records it again", async () => {
  const h = fixture(); await following(h, 9);
  await withNode({ tip: 11, events: { 10: [matched], 11: [settled] }, matches: [paidMatch] }, () => syncBlocks(h.db, API));
  assert.equal(h.rows("SELECT * FROM trades").length, 1);
  const branch = (height: number) => (height >= 11 ? "b" : "a");
  await withNode({ tip: 12, branch, events: { 11: [] , 12: [] } }, () => syncBlocks(h.db, API));
  assert.deepEqual([h.rows("SELECT * FROM trades"), h.rows("SELECT * FROM candles")], [[], []]);
  await withNode({ tip: 13, branch, events: { 13: [settled] }, matches: [paidMatch] }, () => syncBlocks(h.db, API));
  assert.deepEqual(h.rows("SELECT block_index FROM trades"), [{ block_index: 13 }]);
  h.sqlite.close();
});

test("volume is the quote quantity, and a price below one satoshi is not lost", () => {
  // 1,000,000 units for 0.004 BTC: 0.000000004 BTC each.
  const cheap = { ...paidMatch, backward_asset: "CHEAPCOIN", forward_quantity_normalized: "0.00400000", backward_quantity_normalized: "1000000" };
  const order = normalizeOrderMatch(cheap);
  assert.deepEqual([order.price, order.amount, order.volume], [0.000000004, 1_000_000, 0.004]);
  const pool = normalizePoolMatch({
    event_index: 1, tx_hash: "t", order_tx_hash: null, source: "s", lp_asset: "LP", block_index: 1, block_time: 1,
    forward_asset: "CHEAPCOIN", backward_asset: "XCP", forward_quantity_normalized: "3000000", backward_quantity_normalized: "0.01000001",
  });
  assert.deepEqual([pool.amount, pool.volume], [3_000_000, 0.01000001]);
  assert.ok(Math.abs(pool.price * 3_000_000 - 0.01000001) < 1e-15);
});

const addTrade = (h: Harness, id: string, block_index: number, block_time: number, price = 2, amount = 1) =>
  h.sqlite.prepare(`INSERT INTO trades (match_id, pair, base_asset, quote_asset, block_index, block_time, price, amount, volume, side, maker, taker, tx0_hash, tx1_hash)
    VALUES (?, 'AAA_XCP', 'AAA', 'XCP', ?, ?, ?, ?, ?, 'buy', 'm', 't', ?, ?)`).run(id, block_index, block_time, price, amount, price * amount, id, id);

test("candles keep sub-satoshi prices, and the week a year begins in keeps its December", async () => {
  const h = fixture();
  // 2026-12-31 is a Thursday, which is where a weekly bucket starts.
  const december = Date.UTC(2026, 11, 31, 12) / 1000;
  const january = Date.UTC(2027, 0, 2, 12) / 1000;
  addTrade(h, "dec", 1, december, 0.000000004);
  addTrade(h, "jan", 2, january, 0.000000006);
  await aggregateCandlesForPair(h.db, "AAA_XCP", december);
  await aggregateCandlesForPair(h.db, "AAA_XCP", january);
  assert.deepEqual(h.rows("SELECT open, close, trades FROM candles WHERE interval = '1w'"), [{ open: 0.000000004, close: 0.000000006, trades: 2 }]);
  h.sqlite.close();
});

test("a reorg removes candles of every interval that no longer hold a trade", async () => {
  const h = fixture(); await following(h, 9);
  addTrade(h, "orphan", 11, block(11).block_time);
  await h.db.batch(checkpointStatements(h.db, block(10)));
  await h.db.batch(checkpointStatements(h.db, block(11)));
  await resetUndoBaseline(h.db, 9);
  await aggregateCandlesForPair(h.db, "AAA_XCP", block(11).block_time);
  assert.equal(h.rows("SELECT * FROM candles").length, 6);
  await withNode({ tip: 11, branch: (height) => (height >= 11 ? "b" : "a") }, () => syncBlocks(h.db, API));
  assert.deepEqual(h.rows("SELECT interval FROM candles"), []);
  h.sqlite.close();
});

const opened = { event: "OPEN_DISPENSER", event_index: 1, tx_hash: "new", params: {
  tx_hash: "new", tx_index: 2, source: "s", asset: "AAA", give_quantity_normalized: "1", escrow_quantity_normalized: "9",
  give_remaining_normalized: "9", satoshirate: 100, satoshirate_normalized: "0.00000100", status: 0, dispense_count: 0,
} };
const closed = { event: "DISPENSER_UPDATE", event_index: 1, tx_hash: "c", params: { tx_hash: "old", asset: "AAA", status: 10, give_remaining_normalized: "0" } };
for (const [name, event, after] of [["open", opened, 2], ["close", closed, 0]] as const) {
  test(`a reorg that drops only a dispenser ${name} puts that asset's stats back`, async () => {
    const h = fixture(); await following(h, 10);
    h.sqlite.exec(`INSERT INTO dispensers (tx_hash, tx_index, asset, source, give_quantity, escrow_quantity, give_remaining, satoshi_price, price, block_index, block_time, first_seen_at)
      VALUES ('old', 1, 'AAA', 's', 1, 5, 5, 200, 0.000002, 1, 1, 1)`);
    const stats = () => h.rows("SELECT active_dispensers, total_available FROM dispenser_stats WHERE asset = 'AAA'");
    await withNode({ tip: 11, events: { 11: [event] } }, () => syncBlocks(h.db, API));
    assert.deepEqual(stats().map((r) => r.active_dispensers), [after]);
    await withNode({ tip: 11, branch: (height) => (height >= 11 ? "b" : "a") }, () => syncBlocks(h.db, API));
    assert.deepEqual(stats(), [{ active_dispensers: 1, total_available: 5 }]);
    h.sqlite.close();
  });
}

test("a snapshot keeps the applied checkpoint, so the blocks it skipped are replayed", async () => {
  const h = fixture(); await following(h, 9);
  h.sqlite.exec("INSERT OR REPLACE INTO indexer_state VALUES ('snapshot_phase', 'orders'), ('indexer_mode', 'SNAPSHOT_SYNC')");
  const send = { event: "SEND", event_index: 9, tx_hash: "send", params: { status: "valid", asset: "AAA", source: "a", destination: "b", quantity: 1, tx_hash: "send" } };
  const node = { tip: 12, events: { 10: [matched], 11: [settled], 12: [send] }, matches: [paidMatch] };
  await withNode(node, () => runSnapshotStep(h.db, API));
  assert.deepEqual([h.state("last_block_index"), h.state("last_block_hash"), h.state("snapshot_phase")], ["9", block(9).block_hash, "dispensers_0"]);
  assert.deepEqual(h.rows("SELECT floor FROM reorg_undo_state"), [{ floor: 9 }]);
  h.sqlite.exec("UPDATE indexer_state SET value = 'FOLLOWING' WHERE key = 'indexer_mode'");
  await withNode(node, () => syncBlocks(h.db, API));
  assert.deepEqual([h.state("last_block_index"), h.rows("SELECT * FROM trades").length, h.rows("SELECT * FROM sends").length], ["12", 1, 1]);
  h.sqlite.close();
});

test("a first index starts replay from the tip its backfill began at", async () => {
  const h = fixture();
  await withNode({ tip: 9 }, () => ensureStartCheckpoint(h.db, API));
  await withNode({ tip: 12 }, () => ensureStartCheckpoint(h.db, API));
  await withNode({ tip: 12 }, () => runSnapshotStep(h.db, API));
  assert.equal(h.state("last_block_index"), "9");
  // A node that is behind what was applied describes older state: go back to it.
  await h.db.batch(checkpointStatements(h.db, block(12)));
  h.sqlite.exec("UPDATE indexer_state SET value = 'orders' WHERE key = 'snapshot_phase'; INSERT INTO indexer_state VALUES ('pending_block', '{}')");
  await withNode({ tip: 11 }, () => runSnapshotStep(h.db, API));
  assert.deepEqual([h.state("last_block_index"), h.state("pending_block")], ["11", undefined]);
  h.sqlite.close();
});

test("repairing trades adds missing ones, corrects rounded ones, keeps their ids, and survives interruption", async () => {
  const h = fixture(); await following(h, 11);
  const cheap = { ...paidMatch, id: "c0_c1", tx0_hash: "c0", tx1_hash: "c1", backward_asset: "CHEAPCOIN", forward_quantity_normalized: "0.00400000", backward_quantity_normalized: "1000000" };
  const ahead = { ...paidMatch, id: "f0_f1", tx0_hash: "f0", tx1_hash: "f1", block_index: 12, block_time: block(12).block_time };
  h.sqlite.prepare(`INSERT INTO trades (id, match_id, pair, base_asset, quote_asset, block_index, block_time, price, amount, volume, side, maker, taker, tx0_hash, tx1_hash)
    VALUES (77, 'c0_c1', 'CHEAPCOIN_BTC', 'CHEAPCOIN', 'BTC', 11, ?, 0, 1000000, 0, 'sell', 'buyer', 'seller', 'c0', 'c1')`).run(block(11).block_time);
  const node = { tip: 12, matches: [ahead, paidMatch, cheap] };
  h.fail((sql) => sql.includes("INTO candles"));
  await rejects(withNode(node, () => repairOrderTrades(h.db, API)), "Injected");
  h.fail(() => false);
  const again = await withNode(node, () => repairOrderTrades(h.db, API));
  assert.deepEqual([again.inserted, again.corrected, again.pairs, again.done, again.from_block], [0, 0, 2, true, 11]);
  assert.deepEqual(h.rows("SELECT id, price, volume FROM trades WHERE match_id = 'c0_c1'"), [{ id: 77, price: 0.000000004, volume: 0.004 }]);
  assert.deepEqual(h.rows("SELECT match_id FROM trades WHERE pair = 'XCP_BTC'"), [{ match_id: paidMatch.id }], "a block not applied yet is left to sync");
  assert.deepEqual(h.rows("SELECT pair, total_volume FROM pair_stats ORDER BY pair"), [{ pair: "CHEAPCOIN_BTC", total_volume: 0.004 }, { pair: "XCP_BTC", total_volume: 0.00276 }]);
  assert.deepEqual(h.rows("SELECT close FROM candles WHERE pair = 'CHEAPCOIN_BTC' AND interval = '1d'"), [{ close: 0.000000004 }]);
  assert.equal(h.state("trade_repair_pairs"), undefined);
  assert.equal((await withNode(node, () => repairOrderTrades(h.db, API))).pairs, 0);
  h.sqlite.close();
});

test("a page too large to send is asked for again with fewer rows", async () => {
  const limits: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const limit = new URL(String(input)).searchParams.get("limit")!;
    limits.push(limit);
    return Number(limit) > 50
      ? Response.json({ error: "response_too_large" }, { status: 422 })
      : Response.json({ result: [paidMatch], next_cursor: 7 });
  }) as typeof fetch;
  try {
    assert.deepEqual(await fetchOrderMatches(API, "9"), { matches: [paidMatch], nextCursor: "7" });
    globalThis.fetch = (async () => Response.json({ error: "bad cursor" }, { status: 422 })) as typeof fetch;
    await rejects(fetchOrderMatches(API, "9"), "422");
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(limits, ["200", "100", "50"]);
});

test("a repair runs only when asked for, and finishes on its own", async () => {
  const h = fixture(); await following(h, 11);
  const node = { tip: 11, matches: [paidMatch] };
  const tick = () => withNode(node, () => continueTradeRepair(h.db, API));
  assert.equal(await tick(), null);
  assert.deepEqual(h.rows("SELECT id FROM trades"), []);
  h.sqlite.exec("INSERT INTO indexer_state VALUES ('trade_repair_cursor', 'start')");
  await tick();
  assert.deepEqual(h.rows("SELECT match_id FROM trades"), [{ match_id: paidMatch.id }]);
  assert.equal(h.state("trade_repair_cursor"), "pools");
  assert.deepEqual(await tick(), { pool_trades: 0, pairs: 0, done: true });
  assert.equal(h.state("trade_repair_cursor"), undefined);
  assert.equal(await tick(), null);
  h.sqlite.close();
});

test("the pool trade backfill corrects rounded rows once", async () => {
  const h = fixture();
  h.sqlite.exec(`INSERT INTO pool_matches (event_index, tx_hash, source, lp_asset, pair, asset_a, asset_b, forward_asset, backward_asset,
      forward_quantity_raw, backward_quantity_raw, forward_quantity, backward_quantity, block_index, block_time, status, fee_asset)
    VALUES (5, 't', 's', 'LP', 'CHEAPCOIN_XCP', 'CHEAPCOIN', 'XCP', 'CHEAPCOIN', 'XCP', 1000000, 400000, 1000000, 0.004, 1, 1, 'valid', 'XCP');
    INSERT INTO trades (match_id, pair, base_asset, quote_asset, block_index, block_time, price, amount, volume, side, maker, taker, tx0_hash, tx1_hash, source_type)
    VALUES ('pool:5', 'CHEAPCOIN_XCP', 'CHEAPCOIN', 'XCP', 1, 1, 0, 1000000, 0, 'buy', 's', 's', 't', 't', 'pool')`);
  const first = await backfillPoolTradesFromIndexedMatches(h.db);
  assert.deepEqual([first.done, first.affected_pairs], [true, ["CHEAPCOIN_XCP"]]);
  assert.deepEqual(h.rows("SELECT price, volume FROM trades"), [{ price: 0.000000004, volume: 0.004 }]);
  assert.deepEqual((await backfillPoolTradesFromIndexedMatches(h.db)).affected_pairs, []);
  h.sqlite.close();
});
