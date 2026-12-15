import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleOrdersLatest } from "../src/routes/orders-latest";

function makeD1(raw: DatabaseSync, executedSql: string[]): D1Database {
  const prep = (sql: string) => {
    let args: unknown[] = [];
    return {
      bind(...values: unknown[]) {
        args = values;
        return this;
      },
      async first<T>() {
        executedSql.push(sql);
        return (raw.prepare(sql).get(...(args as never[])) as T | undefined) ?? null;
      },
      async all<T>() {
        executedSql.push(sql);
        return { results: raw.prepare(sql).all(...(args as never[])) as T[] };
      },
      async run() {
        executedSql.push(sql);
        raw.prepare(sql).run(...(args as never[]));
        return { success: true };
      },
    };
  };
  return {
    prepare: prep,
    async batch(stmts: Array<{ all: () => Promise<unknown> }>) {
      const out = [];
      for (const s of stmts) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
}

describe("order_status_counts trigger maintenance & handleOrdersLatest fast path", () => {
  it("tracks inserts, status changes, deletes, and hidden pair toggles accurately", async () => {
    const raw = new DatabaseSync(":memory:");
    raw.exec(`
      CREATE TABLE orders (
        tx_hash TEXT PRIMARY KEY,
        pair TEXT NOT NULL,
        base_asset TEXT NOT NULL,
        quote_asset TEXT NOT NULL,
        source TEXT NOT NULL,
        side TEXT NOT NULL,
        price REAL NOT NULL,
        amount REAL NOT NULL,
        give_quantity INTEGER NOT NULL,
        get_quantity INTEGER NOT NULL,
        give_remaining INTEGER NOT NULL,
        get_remaining INTEGER NOT NULL,
        remaining REAL NOT NULL,
        expire_index INTEGER,
        block_index INTEGER NOT NULL,
        block_time INTEGER NOT NULL,
        status TEXT NOT NULL
      );
      CREATE INDEX idx_orders_book ON orders(pair, status, side, price);
      CREATE TABLE pair_stats (
        pair TEXT PRIMARY KEY,
        base_asset_longname TEXT,
        quote_asset_longname TEXT,
        hidden INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE tags (id INTEGER PRIMARY KEY, slug TEXT, name TEXT, tag_type TEXT);
      CREATE TABLE tag_assets (tag_id INTEGER, asset TEXT);

      INSERT INTO pair_stats(pair, hidden) VALUES ('PEPE_XCP', 0), ('SCAM_XCP', 1);
      INSERT INTO orders VALUES
        ('tx1','PEPE_XCP','PEPE','XCP','addr1','bid',1,10,10,10,10,10,10,100,10,1000,'open'),
        ('tx2','PEPE_XCP','PEPE','XCP','addr1','ask',2,10,10,10,0,0,0,100,11,1001,'filled'),
        ('tx3','SCAM_XCP','SCAM','XCP','addr2','bid',1,5,5,5,0,0,0,100,12,1002,'filled'),
        ('tx4','PEPE_XCP','PEPE','XCP','addr3','bid',1,5,5,5,0,0,0,100,13,1003,'invalid');
    `);

    const migration = readFileSync("migrations/0057_order_status_counts.sql", "utf8");
    raw.exec(migration);

    const exact = (statusFilter?: string, includeHidden = false): number => {
      const where = [
        statusFilter ? `o.status = '${statusFilter}'` : `o.status != 'invalid'`,
        includeHidden ? `1=1` : `(ps.hidden IS NULL OR ps.hidden = 0)`,
      ].join(" AND ");
      return (
        raw
          .prepare(`SELECT COUNT(*) AS n FROM orders o LEFT JOIN pair_stats ps ON o.pair = ps.pair WHERE ${where}`)
          .get() as { n: number }
      ).n;
    };

    const sqlLog: string[] = [];
    const db = makeD1(raw, sqlLog);

    const checkAll = async () => {
      for (const [qs, statusFilter, inc] of [
        ["", undefined, false],
        ["?include_hidden=1", undefined, true],
        ["?status=filled", "filled", false],
        ["?status=filled&include_hidden=1", "filled", true],
        ["?status=open", "open", false],
      ] as const) {
        const res = await handleOrdersLatest(new Request(`https://api.xcpdex.com/orders${qs}`), db);
        const body = (await res.json()) as { total: number };
        assert.equal(body.total, exact(statusFilter, inc), `Mismatch for ${qs}`);
      }
    };

    await checkAll();
    assert.ok(sqlLog.some((s) => s.includes("order_status_counts")));
    assert.equal(
      sqlLog.some((s) => s.includes("SELECT COUNT(*) as total FROM orders")),
      false,
      "Unfiltered order total should not scan orders table",
    );

    // Trigger mutations: insert, status update, hide pair, unhide pair, delete
    raw.exec(`INSERT INTO orders VALUES ('tx5','PEPE_XCP','PEPE','XCP','addr1','bid',1,5,5,5,5,5,5,200,14,1004,'open')`);
    await checkAll();

    raw.exec(`UPDATE orders SET status = 'filled' WHERE tx_hash = 'tx5'`);
    await checkAll();

    raw.exec(`UPDATE pair_stats SET hidden = 1 WHERE pair = 'PEPE_XCP'`);
    await checkAll();

    raw.exec(`UPDATE pair_stats SET hidden = 0 WHERE pair = 'PEPE_XCP'`);
    await checkAll();

    raw.exec(`DELETE FROM orders WHERE tx_hash = 'tx3'`);
    await checkAll();

    raw.close();
  });
});
