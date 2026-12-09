import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { refreshDealScores, scoreNewDispensers, scoreNewOrders } from "../src/indexer/deal-scores";
import { buildGrid, resolveWindow } from "../src/routes/ohlc";

function dealsFixture() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort()) {
    try {
      sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "duplicate column name: reserve_a_before") {
        throw error;
      }
    }
  }

  let failWhen: (sql: string) => boolean = () => false;
  const batchSizes: number[] = [];

  class Statement {
    values: unknown[] = [];
    constructor(readonly sql: string) {}
    bind(...values: unknown[]) {
      this.values = values;
      return this;
    }
    async all() {
      if (failWhen(this.sql)) throw new Error("Injected D1 failure");
      return { results: sqlite.prepare(this.sql).all(...(this.values as never[])) };
    }
    async first() {
      if (failWhen(this.sql)) throw new Error("Injected D1 failure");
      return sqlite.prepare(this.sql).get(...(this.values as never[])) ?? null;
    }
    async run() {
      if (failWhen(this.sql)) throw new Error("Injected D1 failure");
      const res = sqlite.prepare(this.sql).run(...(this.values as never[]));
      return { success: true, meta: { changes: Number(res.changes) }, results: [] };
    }
  }

  const db = {
    prepare: (sql: string) => new Statement(sql),
    async batch(stmts: Statement[]) {
      batchSizes.push(stmts.length);
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const s of stmts) results.push(await s.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  } as unknown as D1Database;

  return { sqlite, db, batchSizes, fail: (fn: (sql: string) => boolean) => { failWhen = fn; } };
}

test("resolveWindow clamps from-only requests to limit and rejects NaN inputs", () => {
  const fromZero = new URL("https://api.xcpdex.com/ohlc/PEPECASH_XCP?interval=1h&from=0&limit=300");
  const w1 = resolveWindow(fromZero, "1h", 300);
  const grid1 = buildGrid([], 1.5, w1.windowStart, w1.windowEnd, "1h");
  assert.equal(grid1.length, 300);

  const nonNumeric = new URL("https://api.xcpdex.com/ohlc/PEPECASH_XCP?interval=1h&from=abc&to=xyz");
  const w2 = resolveWindow(nonNumeric, "1h", 50);
  assert.ok(Number.isFinite(w2.windowStart) && Number.isFinite(w2.windowEnd));
  const grid2 = buildGrid([], 1.5, w2.windowStart, w2.windowEnd, "1h");
  assert.equal(grid2.length, 50);

  assert.deepEqual(buildGrid([], 1.5, Number.NaN, 1000, "1h"), []);
  assert.deepEqual(buildGrid([], 1.5, 2000, 1000, "1h"), []);
});

test("refreshDealScores keeps existing deals intact on mid-sweep failure and prunes stale deals after success", async () => {
  const h = dealsFixture();
  const now = Math.floor(Date.now() / 1000);

  h.sqlite.exec(`
    INSERT INTO tags (id, slug, name, tag_type) VALUES (1, 'rare-pepe', 'Rare Pepe', 'collection');
    INSERT INTO tag_assets (tag_id, asset) VALUES (1, 'RAREPEPE');
    INSERT INTO assets (asset, supply_normalized, locked, divisible, updated_at) VALUES ('RAREPEPE', 100, 1, 0, ${now});
    INSERT INTO pair_stats (pair, base_asset, quote_asset, total_trade_count, last_price, last_trade_time, first_trade_time, unique_traders, bid_count, hidden)
      VALUES ('RAREPEPE_XCP', 'RAREPEPE', 'XCP', 5, 100, ${now - 3600}, ${now - 86400 * 10}, 5, 2, 0);
    INSERT INTO trades (match_id, pair, base_asset, quote_asset, block_index, block_time, price, amount, volume, side, maker, taker, tx0_hash, tx1_hash)
      VALUES ('m1','RAREPEPE_XCP','RAREPEPE','XCP',1,${now - 1000},100,1,100,'buy','a','b','t0_1','t1_1'),
             ('m2','RAREPEPE_XCP','RAREPEPE','XCP',2,${now - 900},100,1,100,'buy','a','b','t0_2','t1_2'),
             ('m3','RAREPEPE_XCP','RAREPEPE','XCP',3,${now - 800},100,1,100,'buy','a','b','t0_3','t1_3');
    INSERT INTO orders (tx_hash, tx_index, pair, base_asset, quote_asset, source, side, price, amount, give_remaining, get_remaining, expiration, block_index, block_time, status, first_seen_at)
      VALUES ('ord_new', 1, 'RAREPEPE_XCP', 'RAREPEPE', 'XCP', 'seller', 'ask', 50, 1, 1, 50, 1000, 3, ${now - 500}, 'open', ${now - 500});
    INSERT INTO deal_scores (listing_id, listing_type, asset, quote, listing_price, fair_value, updated_at)
      VALUES ('stale_listing', 'order', 'OLDPEPE', 'XCP', 10, 50, ${now - 3600});
  `);

  // Inject failure during dispenser pass — stale_listing must NOT have been wiped up front.
  h.fail((sql) => sql.includes("FROM dispensers d") && sql.includes("JOIN dispenser_stats ds"));
  let failed = false;
  try {
    await refreshDealScores(h.db);
  } catch (err) {
    failed = String(err).includes("Injected D1 failure");
  }
  assert.ok(failed, "Expected injected mid-sweep failure");
  const afterFailure = h.sqlite.prepare("SELECT listing_id FROM deal_scores ORDER BY listing_id").all() as { listing_id: string }[];
  assert.ok(afterFailure.some((r) => r.listing_id === "stale_listing"));

  // Now allow full sweep to succeed — ord_new is upserted and stale_listing is deleted at the end.
  h.fail(() => false);
  const res = await refreshDealScores(h.db);
  assert.equal(res.processed, 1);
  const afterSuccess = h.sqlite.prepare("SELECT listing_id FROM deal_scores ORDER BY listing_id").all() as { listing_id: string }[];
  assert.deepEqual(afterSuccess.map((r) => r.listing_id), ["ord_new"]);
  h.sqlite.close();
});

test("scoreNewOrders chunks >100 upserts and deletes stale deals when pair/asset becomes ineligible", async () => {
  const h = dealsFixture();
  const now = Math.floor(Date.now() / 1000);

  h.sqlite.exec(`
    INSERT INTO tags (id, slug, name, tag_type) VALUES (1, 'rare-pepe', 'Rare Pepe', 'collection');
    INSERT INTO tag_assets (tag_id, asset) VALUES (1, 'MANYORDER');
    INSERT INTO assets (asset, supply_normalized, locked, divisible, updated_at) VALUES ('MANYORDER', 500, 1, 0, ${now});
    INSERT INTO pair_stats (pair, base_asset, quote_asset, total_trade_count, last_price, last_trade_time, first_trade_time, unique_traders, bid_count, hidden)
      VALUES ('MANYORDER_XCP', 'MANYORDER', 'XCP', 5, 100, ${now - 3600}, ${now - 86400 * 10}, 5, 2, 0);
    INSERT INTO trades (match_id, pair, base_asset, quote_asset, block_index, block_time, price, amount, volume, side, maker, taker, tx0_hash, tx1_hash)
      VALUES ('m1','MANYORDER_XCP','MANYORDER','XCP',1,${now - 1000},100,1,100,'buy','a','b','t0_1','t1_1'),
             ('m2','MANYORDER_XCP','MANYORDER','XCP',2,${now - 900},100,1,100,'buy','a','b','t0_2','t1_2'),
             ('m3','MANYORDER_XCP','MANYORDER','XCP',3,${now - 800},100,1,100,'buy','a','b','t0_3','t1_3');
  `);

  const insOrder = h.sqlite.prepare(`
    INSERT INTO orders (tx_hash, tx_index, pair, base_asset, quote_asset, source, side, price, amount, give_remaining, get_remaining, expiration, block_index, block_time, status, first_seen_at)
    VALUES (?, ?, 'MANYORDER_XCP', 'MANYORDER', 'XCP', 'seller', 'ask', 50, 1, 1, 50, 1000, 3, ?, 'open', ?)
  `);
  for (let i = 0; i < 120; i++) {
    insOrder.run(`ord_${i}`, i + 1, now - 500, now - 500);
  }

  const scored = await scoreNewOrders(h.db, ["MANYORDER_XCP"]);
  assert.equal(scored, 120);
  assert.ok(h.batchSizes.length >= 3, `Expected chunked batches, got ${JSON.stringify(h.batchSizes)}`);
  assert.ok(h.batchSizes.every((size) => size <= 50), `Batch exceeded 50: ${JSON.stringify(h.batchSizes)}`);

  // Now hide the pair -> scoreNewOrders must delete all stale deal_scores for it.
  h.sqlite.exec(`UPDATE pair_stats SET hidden = 1 WHERE pair = 'MANYORDER_XCP'`);
  await scoreNewOrders(h.db, ["MANYORDER_XCP"]);
  const remainingOrders = h.sqlite.prepare("SELECT COUNT(*) AS n FROM deal_scores WHERE asset = 'MANYORDER'").get() as { n: number };
  assert.equal(remainingOrders.n, 0);

  // Also verify scoreNewDispensers cleans stale deals when dispenser asset becomes hidden/ineligible.
  h.sqlite.exec(`
    INSERT INTO deal_scores (listing_id, listing_type, asset, quote, listing_price, fair_value, updated_at)
      VALUES ('disp_stale', 'dispenser', 'MANYORDER', 'BTC', 0.001, 0.01, ${now});
    INSERT INTO dispenser_stats (asset, total_dispense_count, hidden) VALUES ('MANYORDER', 5, 1);
  `);
  await scoreNewDispensers(h.db, ["MANYORDER"]);
  const remainingDisp = h.sqlite.prepare("SELECT COUNT(*) AS n FROM deal_scores WHERE listing_id = 'disp_stale'").get() as { n: number };
  assert.equal(remainingDisp.n, 0);

  h.sqlite.close();
});
