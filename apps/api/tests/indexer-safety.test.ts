import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireLease, WRITER_LOCK_KEY } from "../src/indexer/lock";
import {
  buildPoolSnapshotStmt,
  processOpenPool,
  processPoolDeposit,
  processPoolUpdate,
  rebuildPoolFromHistory,
} from "../src/indexer/pools";
import { syncPools } from "../src/indexer/pool-snapshot";
import { resetUndoBaseline, restoreUndo } from "../src/indexer/reorg-undo";
import { closeExpiredOrders, updateOrderBookStats } from "../src/indexer/stats";

function indexerFixture() {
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
  sqlite.exec("INSERT INTO reorg_undo_state(singleton,floor) VALUES(1,0)");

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
    prepare: (sql: string) => new Statement(sql),
    async batch(stmts: Statement[]) {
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

  return { sqlite, db };
}

test("acquireLease prevents concurrent acquisition and stale holder cannot release a stolen lease", async () => {
  const h = indexerFixture();

  const leaseA = await acquireLease(h.db, WRITER_LOCK_KEY, 900, 1000);
  assert.ok(leaseA);

  // Concurrent caller inside TTL is rejected.
  const denied = await acquireLease(h.db, WRITER_LOCK_KEY, 900, 1500);
  assert.equal(denied, null);

  // After TTL expires, holder B steals the lease.
  const leaseB = await acquireLease(h.db, WRITER_LOCK_KEY, 900, 2000);
  assert.ok(leaseB);
  assert.notEqual(leaseA!.token, leaseB!.token);

  // Holder A's late release MUST NOT clear holder B's active lease.
  await leaseA!.release();
  const row = h.sqlite.prepare("SELECT value FROM indexer_state WHERE key = ?").get(WRITER_LOCK_KEY) as { value: string } | undefined;
  assert.equal(row?.value, leaseB!.token);

  // Holder B's release clears the lease cleanly.
  await leaseB!.release();
  const after = h.sqlite.prepare("SELECT value FROM indexer_state WHERE key = ?").get(WRITER_LOCK_KEY);
  assert.equal(after, undefined);
  h.sqlite.close();
});

test("rebuildPoolFromHistory preserves snapshot-synced pools without pool_updates and does not clobber fresher reserves", async () => {
  const h = indexerFixture();

  // Case 1: Pool created via /pools snapshot with ZERO pool_updates rows.
  const snapStmt = buildPoolSnapshotStmt(
    {
      lp_asset: "LP_SNAP",
      asset_a: "PEPECASH",
      asset_b: "XCP",
      reserve_a: 100000000,
      reserve_b: 500000000,
      reserve_a_normalized: "1",
      reserve_b_normalized: "5",
      block_index: 950000,
      block_time: 1800000000,
      tx_hash: "snap_tx",
    },
    1800000000
  );
  assert.ok(snapStmt);
  await snapStmt!.stmt(h.db).run();

  // LP transfer triggers rebuildPoolFromHistory with no rollbackTo -> MUST NOT delete pool.
  await rebuildPoolFromHistory(h.db, "LP_SNAP");
  const snapPool = h.sqlite
    .prepare("SELECT lp_asset, reserve_a, reserve_b FROM pools WHERE lp_asset = 'LP_SNAP'")
    .get() as { lp_asset: string; reserve_a: number; reserve_b: number } | undefined;
  assert.ok(snapPool, "Snapshot-synced pool must not be deleted");
  assert.equal(snapPool!.reserve_a, 1);
  assert.equal(snapPool!.reserve_b, 5);

  // Case 2: Older pool_updates row (block 940000) must NOT clobber fresher snapshot (block 950000).
  const oldUpdate = processPoolUpdate(
    {
      asset_a: "PEPECASH",
      asset_b: "XCP",
      reserve_a: 200000000,
      reserve_b: 1000000000,
      reserve_a_normalized: "2",
      reserve_b_normalized: "10",
    },
    "LP_SNAP",
    1,
    940000,
    1790000000,
    "old_tx"
  );
  assert.ok(oldUpdate);
  await oldUpdate!.stmt(h.db).run();

  await rebuildPoolFromHistory(h.db, "LP_SNAP");
  const stillFresh = h.sqlite
    .prepare("SELECT reserve_a, reserve_b, last_block_index FROM pools WHERE lp_asset = 'LP_SNAP'")
    .get() as { reserve_a: number; reserve_b: number; last_block_index: number };
  assert.equal(stillFresh.reserve_a, 1);
  assert.equal(stillFresh.reserve_b, 5);
  assert.equal(stillFresh.last_block_index, 950000);

  // Case 3: Explicit reorg rollback past opened_block_index DOES delete an orphaned pool.
  h.sqlite.prepare("DELETE FROM pool_updates WHERE lp_asset = 'LP_SNAP'").run();
  await rebuildPoolFromHistory(h.db, "LP_SNAP", { rollbackTo: 949999 });
  const deleted = h.sqlite.prepare("SELECT lp_asset FROM pools WHERE lp_asset = 'LP_SNAP'").get();
  assert.equal(deleted, undefined);
  h.sqlite.close();
});

test("sortPoolAssets swaps reserves and quantities when upstream assets arrive unsorted", async () => {
  const h = indexerFixture();

  // Upstream emits XCP first, AAA second -> sortPoolAssets reorders to (AAA, XCP)
  const open = processOpenPool(
    {
      asset_a: "XCP",
      asset_b: "AAA",
      lp_asset: "LP_SWAP",
      tx_hash: "tx_open",
      reserve_a: 200,
      reserve_b: 900,
      reserve_a_normalized: "2",
      reserve_b_normalized: "9",
    },
    1,
    100,
    1800000000
  );
  assert.ok(open);
  await open!.stmt(h.db).run();

  const row = h.sqlite
    .prepare("SELECT asset_a, asset_b, reserve_a_raw, reserve_b_raw, reserve_a, reserve_b FROM pool_updates WHERE lp_asset = 'LP_SWAP'")
    .get() as { asset_a: string; asset_b: string; reserve_a_raw: number; reserve_b_raw: number; reserve_a: number; reserve_b: number };
  assert.equal(row.asset_a, "AAA");
  assert.equal(row.asset_b, "XCP");
  assert.equal(row.reserve_a_raw, 900);
  assert.equal(row.reserve_b_raw, 200);
  assert.equal(row.reserve_a, 9);
  assert.equal(row.reserve_b, 2);

  const dep = processPoolDeposit(
    {
      asset_a: "XCP",
      asset_b: "AAA",
      tx_hash: "tx_dep",
      source: "alice",
      quantity_a: 10,
      quantity_b: 50,
      quantity_minted: 25,
      quantity_a_normalized: "0.1",
      quantity_b_normalized: "0.5",
      quantity_minted_normalized: "0.25",
    },
    "LP_SWAP",
    2,
    100,
    1800000000
  );
  assert.ok(dep);
  await dep!.stmt(h.db).run();
  const depRow = h.sqlite
    .prepare("SELECT asset_a, asset_b, quantity_a, quantity_b FROM pool_deposits WHERE tx_hash = 'tx_dep'")
    .get() as { asset_a: string; asset_b: string; quantity_a: number; quantity_b: number };
  assert.equal(depRow.asset_a, "AAA");
  assert.equal(depRow.asset_b, "XCP");
  assert.equal(depRow.quantity_a, 0.5);
  assert.equal(depRow.quantity_b, 0.1);
  h.sqlite.close();
});

test("closeExpiredOrders and syncPools record reorg_undo before-images and restore cleanly on rollback", async () => {
  const h = indexerFixture();
  h.sqlite.exec(`
    INSERT INTO indexer_state(key, value) VALUES ('last_block_index', '10');
    INSERT INTO orders(tx_hash, tx_index, pair, base_asset, quote_asset, source, side, price, amount, give_remaining, get_remaining, expiration, expire_index, block_index, block_time, status, first_seen_at)
      VALUES ('exp_ord', 1, 'AAA_XCP', 'AAA', 'XCP', 'alice', 'ask', 10, 5, 5, 50, 5, 10, 5, 1800000000, 'open', 1800000000);
    INSERT INTO pools(lp_asset, pair, asset_a, asset_b, reserve_a_raw, reserve_b_raw, reserve_a, reserve_b, last_block_index, updated_at)
      VALUES ('LP1', 'AAA_XCP', 'AAA', 'XCP', 100, 200, 1, 2, 9, 1800000000);
  `);

  const closed = await closeExpiredOrders(h.db, 1800000500);
  assert.equal(closed, 1);
  assert.equal(
    (h.sqlite.prepare("SELECT status FROM orders WHERE tx_hash = 'exp_ord'").get() as { status: string }).status,
    "expired"
  );

  // Scoped updateOrderBookStats updates only touched pairs cleanly.
  await updateOrderBookStats(h.db, 1800000500, ["AAA_XCP"]);

  // syncPools with undoBlock records before-image of pools row.
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json({
      result: [
        {
          lp_asset: "LP1",
          asset_a: "AAA",
          asset_b: "XCP",
          reserve_a: 300,
          reserve_b: 400,
          reserve_a_normalized: "3",
          reserve_b_normalized: "4",
          block_index: 10,
          block_time: 1800000500,
        },
      ],
      next_cursor: null,
    });
  try {
    await syncPools(h.db, "https://core.test", 1, null, { undoBlock: 10 });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(
    (h.sqlite.prepare("SELECT reserve_a FROM pools WHERE lp_asset = 'LP1'").get() as { reserve_a: number }).reserve_a,
    3
  );

  // Rolling back to block 9 must restore BOTH the expired order AND the prior pool reserves!
  await restoreUndo(h.db, 9);
  assert.equal(
    (h.sqlite.prepare("SELECT status, closed_at FROM orders WHERE tx_hash = 'exp_ord'").get() as { status: string; closed_at: number | null }).status,
    "open"
  );
  assert.equal(
    (h.sqlite.prepare("SELECT reserve_a, reserve_b FROM pools WHERE lp_asset = 'LP1'").get() as { reserve_a: number }).reserve_a,
    1
  );

  // resetUndoBaseline clears journal and sets floor.
  await resetUndoBaseline(h.db, 50);
  const floor = h.sqlite.prepare("SELECT floor FROM reorg_undo_state WHERE singleton = 1").get() as { floor: number };
  assert.equal(floor.floor, 50);
  h.sqlite.close();
});
