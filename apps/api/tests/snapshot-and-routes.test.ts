import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { runCatchupDispenserStats } from "../src/indexer/aggregate";
import { backfillDispenses, backfillDispensers, backfillTrades } from "../src/indexer/backfill";
import { runSnapshotStep } from "../src/indexer/snapshot";
import { handleAssetActivity } from "../src/routes/asset-activity";
import { handleAssetRankings } from "../src/routes/asset-rankings";

function fullFixture() {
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

  let batchCalls = 0;

  class Statement {
    values: unknown[] = [];
    constructor(readonly sql: string) {}
    bind(...values: unknown[]) {
      this.values = values;
      return this;
    }
    async all() {
      return { results: sqlite.prepare(this.sql).all(...(this.values as never[])) };
    }
    async first() {
      return sqlite.prepare(this.sql).get(...(this.values as never[])) ?? null;
    }
    async run() {
      const res = sqlite.prepare(this.sql).run(...(this.values as never[]));
      return { success: true, meta: { changes: Number(res.changes) }, results: [] };
    }
  }

  const db = {
    withSession() { return this; },
    prepare: (sql: string) => new Statement(sql),
    async batch(stmts: Statement[]) {
      batchCalls++;
      sqlite.exec("BEGIN");
      try {
        const results = [];
        for (const s of stmts) {
          const isSelect = /^\s*SELECT\b/i.test(s.sql);
          results.push(isSelect ? await s.all() : await s.run());
        }
        sqlite.exec("COMMIT");
        return results;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  } as unknown as D1Database;

  return { sqlite, db, getBatchCalls: () => batchCalls };
}

test("SNAPSHOT_SYNC finalize seeds closed-dispenser assets into dispenser_stats for catchup totals", async () => {
  const h = fullFixture();
  h.sqlite.exec(`
    INSERT OR REPLACE INTO indexer_state(key, value) VALUES ('indexer_mode', 'SNAPSHOT_SYNC'), ('snapshot_phase', 'finalize');
    -- Asset with an open dispenser
    INSERT INTO dispensers(tx_hash, tx_index, asset, source, give_quantity, escrow_quantity, give_remaining, satoshi_price, price, status, block_index, block_time, first_seen_at)
      VALUES ('d_open', 1, 'OPENASSET', 's1', 1, 10, 5, 100000, 0.001, 0, 10, 1800000000, 1800000000);
    INSERT INTO dispenses(tx_hash, dispense_index, asset, block_index, block_time, source, destination, dispense_quantity, btc_amount, price, dispenser_tx_hash, quote_volume, execution_price, payment_asset_count)
      VALUES ('tx_o', 0, 'OPENASSET', 11, 1800000100, 's1', 'b1', 1, 0.001, 0.001, 'd_open', 0.001, 0.001, 1);
    -- Asset whose only dispenser is CLOSED (status = 10), still has historical dispenses
    INSERT INTO dispensers(tx_hash, tx_index, asset, source, give_quantity, escrow_quantity, give_remaining, satoshi_price, price, status, block_index, block_time, first_seen_at)
      VALUES ('d_closed', 2, 'CLOSEDASSET', 's2', 1, 1, 0, 500000, 0.005, 10, 10, 1800000000, 1800000000);
    INSERT INTO dispenses(tx_hash, dispense_index, asset, block_index, block_time, source, destination, dispense_quantity, btc_amount, price, dispenser_tx_hash, quote_volume, execution_price, payment_asset_count)
      VALUES ('tx_c', 0, 'CLOSEDASSET', 12, 1800000200, 's2', 'b2', 1, 0.005, 0.005, 'd_closed', 0.005, 0.005, 1);
  `);

  const stepRes = await runSnapshotStep(h.db, "https://core.test");
  assert.equal(stepRes.step, "finalize");

  const seeded = h.sqlite
    .prepare("SELECT asset FROM dispenser_stats ORDER BY asset")
    .all() as { asset: string }[];
  assert.deepEqual(seeded.map((r) => r.asset), ["CLOSEDASSET", "OPENASSET"]);

  // Running catchup dispenser stats must compute full totals for CLOSEDASSET too.
  h.sqlite.exec("INSERT OR REPLACE INTO indexer_state(key, value) VALUES ('dispenser_stats_cursor', '')");
  await runCatchupDispenserStats(h.db);

  const totals = h.sqlite
    .prepare("SELECT SUM(total_dispense_count) AS cnt, SUM(total_btc_spent) AS btc FROM dispenser_stats")
    .get() as { cnt: number; btc: number };
  assert.equal(totals.cnt, 2);
  assert.ok(Math.abs(totals.btc - 0.006) < 1e-9);
  h.sqlite.close();
});

test("backfillTrades, backfillDispenses, and backfillDispensers terminate cleanly on empty page with persisted cursor", async () => {
  const h = fullFixture();
  h.sqlite.exec(`
    INSERT INTO indexer_state(key, value) VALUES
      ('trade_backfill_cursor', '999'), ('trade_backfill_total', '100'),
      ('dispense_backfill_cursor', '888'), ('dispense_backfill_total', '100'),
      ('dispenser_backfill_cursor', '777'), ('dispenser_backfill_total', '100');
  `);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ result: [], next_cursor: 12345 });
  try {
    const t = await backfillTrades(h.db, "https://core.test", 5);
    assert.equal(t.done, true);
    assert.equal(
      (h.sqlite.prepare("SELECT value FROM indexer_state WHERE key = 'indexer_mode'").get() as { value: string }).value,
      "BACKFILL_DISPENSES"
    );

    const d1 = await backfillDispenses(h.db, "https://core.test", 5);
    assert.equal(d1.done, true);
    assert.equal(
      (h.sqlite.prepare("SELECT value FROM indexer_state WHERE key = 'indexer_mode'").get() as { value: string }).value,
      "BACKFILL_DISPENSERS"
    );

    const d2 = await backfillDispensers(h.db, "https://core.test", 5);
    assert.equal(d2.done, true);
    assert.equal(
      (h.sqlite.prepare("SELECT value FROM indexer_state WHERE key = 'indexer_mode'").get() as { value: string }).value,
      "SNAPSHOT_SYNC"
    );
  } finally {
    globalThis.fetch = originalFetch;
    h.sqlite.close();
  }
});

test("handleAssetRankings batches D1 queries into 2 round trips and rejects invalid asset probes", async () => {
  const h = fullFixture();
  h.sqlite.exec(`
    INSERT INTO dispenser_stats(asset, total_btc_spent, total_dispense_count, unique_buyers)
      VALUES ('PEPECASH', 10, 50, 20), ('OTHER', 5, 10, 5);
    INSERT INTO pair_stats(pair, base_asset, quote_asset, total_trade_count, total_volume, unique_traders, open_orders)
      VALUES ('PEPECASH_XCP', 'PEPECASH', 'XCP', 100, 5000, 40, 3);
  `);

  const bad = await handleAssetRankings(
    new Request("https://api.xcpdex.com/asset/bad%20probe/rankings"),
    h.db,
    "../etc/passwd"
  );
  assert.equal(bad.status, 400);
  assert.equal(h.getBatchCalls(), 0);

  const ok = await handleAssetRankings(
    new Request("https://api.xcpdex.com/asset/PEPECASH/rankings"),
    h.db,
    "PEPECASH"
  );
  assert.equal(ok.status, 200);
  assert.equal(h.getBatchCalls(), 2);
  const body = (await ok.json()) as { asset: string; rankings: { metric: string; rank: number }[] };
  assert.equal(body.asset, "PEPECASH");
  assert.equal(body.rankings.length, 5);
  assert.ok(body.rankings.every((r) => r.rank === 1));
  h.sqlite.close();
});

test("handleAssetActivity validates asset param and uses bounded D1 cache only for heavy currencies", async () => {
  const h = fullFixture();
  const bad = await handleAssetActivity(
    new Request("https://api.xcpdex.com/asset/bad/activity"),
    h.db,
    "../etc/passwd"
  );
  assert.equal(bad.status, 400);

  const normal = await handleAssetActivity(
    new Request("https://api.xcpdex.com/asset/RANDOMCARD/activity"),
    h.db,
    "RANDOMCARD"
  );
  assert.equal(normal.status, 200);
  assert.equal(
    (h.sqlite.prepare("SELECT COUNT(*) AS n FROM analytics_response_cache").get() as { n: number }).n,
    0
  );

  const xcpFirst = await handleAssetActivity(
    new Request("https://api.xcpdex.com/asset/XCP/activity"),
    h.db,
    "XCP"
  );
  assert.equal(xcpFirst.status, 200);
  assert.equal(
    (h.sqlite.prepare("SELECT COUNT(*) AS n FROM analytics_response_cache").get() as { n: number }).n,
    1
  );

  const xcpHit = await handleAssetActivity(
    new Request("https://api.xcpdex.com/asset/XCP/activity"),
    h.db,
    "XCP"
  );
  assert.equal(xcpHit.headers.get("x-activity-cache"), "HIT");
  h.sqlite.close();
});
