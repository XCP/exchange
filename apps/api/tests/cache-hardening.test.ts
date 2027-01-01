import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { cachedAnalytics } from "../src/lib/analytics-cache";
import { pruneExpiredD1Cache, readD1Cache, writeD1Cache } from "../src/lib/d1-cache";
import { handleAssets } from "../src/routes/assets";
import { handleMempool } from "../src/routes/mempool";
import { cacheControl, canonicalEdgeCacheUrl, isCacheableControl } from "../src/utils/cache";

function cacheFixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0050_analytics_response_cache.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0055_analytics_cache_expiry_index.sql", "utf8"));
  sqlite.exec(`
    CREATE TABLE pair_stats (
      pair TEXT PRIMARY KEY, base_asset TEXT, quote_asset TEXT, hidden INTEGER DEFAULT 0,
      base_volume_24h REAL DEFAULT 0, volume_24h REAL DEFAULT 0, trade_count_24h INTEGER DEFAULT 0,
      price_change_24h REAL DEFAULT 0, last_price REAL, last_trade_time INTEGER,
      total_base_volume REAL DEFAULT 0, total_volume REAL DEFAULT 0, total_trade_count INTEGER DEFAULT 0
    );
    CREATE TABLE dispenser_stats (
      asset TEXT PRIMARY KEY, hidden INTEGER DEFAULT 0, active_dispensers INTEGER DEFAULT 0,
      cheapest_price REAL, last_dispense_time INTEGER
    );
    CREATE TABLE assets (
      asset TEXT PRIMARY KEY, asset_longname TEXT, divisible INTEGER DEFAULT 0,
      supply_normalized REAL, first_issuance_block_index INTEGER
    );
  `);
  const db = {
    withSession() { return this; },
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          // D1's per-statement limit; node:sqlite alone would allow far more.
          if (args.length > 100) throw new Error("too many SQL variables");
          values = args;
          return this;
        },
        async first() { return sqlite.prepare(sql).get(...(values as never[])) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...(values as never[])) }; },
        async run() {
          const res = sqlite.prepare(sql).run(...(values as never[]));
          return { success: true, meta: { changes: Number(res.changes) } };
        },
      };
    },
  } as unknown as D1Database;
  return { sqlite, db };
}

test("cacheControl never amplifies TTL to 1 hour when _block is present", () => {
  const urlWithBlock = new URL("https://api.xcpdex.com/assets?_block=900000&limit=50");
  assert.equal(cacheControl(urlWithBlock, 12), "public, max-age=12");
  assert.equal(cacheControl(urlWithBlock, 10, 3600), "public, max-age=10");
  assert.equal(cacheControl(urlWithBlock, 0), "no-store");
});

test("canonicalEdgeCacheUrl strips _block and tracking params and sorts allowlisted params", () => {
  const a = canonicalEdgeCacheUrl(
    "https://api.xcpdex.com/markets?sort=volume_24h&timeframe=24h&_block=900001&utm_source=x&probe=1"
  );
  const b = canonicalEdgeCacheUrl(
    "https://api.xcpdex.com/markets?timeframe=24h&sort=volume_24h&fbclid=abc"
  );
  assert.equal(a, b);
  assert.equal(a, "https://api.xcpdex.com/markets?sort=volume_24h&timeframe=24h&__accounting=2");
});

test("isCacheableControl rejects max-age=0, no-store, private, and missing headers", () => {
  assert.equal(isCacheableControl(null), false);
  assert.equal(isCacheableControl("public, max-age=0"), false);
  assert.equal(isCacheableControl("no-store"), false);
  assert.equal(isCacheableControl("private, max-age=60"), false);
  assert.equal(isCacheableControl("public, max-age=60"), true);
  assert.equal(isCacheableControl("public, max-age=0, s-maxage=120"), true);
});

test("pruneExpiredD1Cache uses the expiry index and deletes only expired rows up to batchLimit", async () => {
  const { sqlite, db } = cacheFixture();
  await writeD1Cache(db, "expired/1", '{"a":1}', 900);
  await writeD1Cache(db, "expired/2", '{"a":2}', 950);
  await writeD1Cache(db, "expired/3", '{"a":3}', 1000);
  await writeD1Cache(db, "fresh/1", '{"a":4}', 1001);

  const plan = sqlite
    .prepare(
      `EXPLAIN QUERY PLAN
       SELECT cache_key FROM analytics_response_cache WHERE expires_at <= ? LIMIT ?`
    )
    .all(1000, 2);
  assert.ok(JSON.stringify(plan).includes("idx_analytics_response_cache_expires"));

  const firstPrune = await pruneExpiredD1Cache(db, 1000, 2);
  assert.equal(firstPrune, 2);
  const secondPrune = await pruneExpiredD1Cache(db, 1000, 2);
  assert.equal(secondPrune, 1);

  const remaining = sqlite.prepare("SELECT cache_key FROM analytics_response_cache").all() as { cache_key: string }[];
  assert.deepEqual(remaining.map((r) => r.cache_key), ["fresh/1"]);
  assert.ok(await readD1Cache(db, "fresh/1", () => 1000));
  sqlite.close();
});

test("cachedAnalytics does not persist no-store responses (degraded upstream totals)", async () => {
  const { sqlite, db } = cacheFixture();
  const req = new Request("https://api.xcpdex.com/analytics?timeframe=all&section=summary");
  const res = await cachedAnalytics(
    req,
    db,
    async () => Response.json({ degraded: true }, { headers: { "Cache-Control": "no-store" } }),
    () => 1000,
  );
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-analytics-cache"), "BYPASS");
  const rows = sqlite.prepare("SELECT COUNT(*) AS n FROM analytics_response_cache").get() as { n: number };
  assert.equal(rows.n, 0);
  sqlite.close();
});

test("/assets only caches allowlisted limits in D1 and never amplifies hit TTL with _block", async () => {
  const { sqlite, db } = cacheFixture();

  // Arbitrary limit=17 should bypass D1 cache completely.
  const resArbitrary = await handleAssets(
    new Request("https://api.xcpdex.com/assets?limit=17&_block=900000"),
    db
  );
  assert.equal(resArbitrary.status, 200);
  assert.equal(resArbitrary.headers.get("cache-control"), "public, max-age=60");
  assert.equal(
    (sqlite.prepare("SELECT COUNT(*) AS n FROM analytics_response_cache").get() as { n: number }).n,
    0
  );

  // Allowlisted limit=50 writes one D1 entry; hit with _block stays clamped <= 60s.
  const resFirst = await handleAssets(
    new Request("https://api.xcpdex.com/assets?limit=50&_block=900000"),
    db
  );
  assert.equal(resFirst.status, 200);
  assert.equal(
    (sqlite.prepare("SELECT COUNT(*) AS n FROM analytics_response_cache").get() as { n: number }).n,
    1
  );

  const resHit = await handleAssets(
    new Request("https://api.xcpdex.com/assets?limit=50&_block=900001"),
    db
  );
  assert.equal(resHit.headers.get("x-assets-cache"), "HIT");
  const cc = resHit.headers.get("cache-control") ?? "";
  const match = cc.match(/^public, max-age=(\d+)$/);
  assert.ok(match && Number(match[1]) <= 60, `Expected clamped max-age <= 60, got ${cc}`);
  sqlite.close();
});

test("/mempool returns no-store on upstream failure and never pins for 1h under _block", async () => {
  const { sqlite, db } = cacheFixture();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("error", { status: 503 });
    const failRes = await handleMempool(
      new Request("https://api.xcpdex.com/mempool?kind=dispense&_block=900000"),
      { CP_API_BASE: "https://core.test", DB: db }
    );
    assert.equal(failRes.status, 200);
    assert.equal(failRes.headers.get("cache-control"), "no-store");
    const failBody = (await failRes.json()) as { upstream_ok: boolean; entries: unknown[] };
    assert.equal(failBody.upstream_ok, false);
    assert.deepEqual(failBody.entries, []);

    globalThis.fetch = async () =>
      Response.json({
        result: [
          {
            event: "DISPENSE",
            tx_hash: "tx1",
            timestamp: 100,
            params: { asset: "XCP", dispenser_tx_hash: "disp1", dispense_quantity: 100000000 },
          },
          {
            event: "OPEN_ORDER",
            tx_hash: "tx2",
            timestamp: 101,
            params: { give_asset: "XCP", get_asset: "BTC", give_quantity: 100000000 },
          },
        ],
      });
    const okRes = await handleMempool(
      new Request("https://api.xcpdex.com/mempool?kind=dispense&_block=900000"),
      { CP_API_BASE: "https://core.test", DB: db }
    );
    assert.equal(okRes.headers.get("cache-control"), "public, max-age=10");
    const okBody = (await okRes.json()) as { upstream_ok: boolean; count: number; entries: { tx_hash: string }[] };
    assert.equal(okBody.upstream_ok, true);
    assert.equal(okBody.count, 1);
    assert.equal(okBody.entries[0].tx_hash, "tx1");
  } finally {
    globalThis.fetch = originalFetch;
    sqlite.close();
  }
});

test("/assets accepts its full 200-name filter within D1's bind limit", async () => {
  const { sqlite, db } = cacheFixture();
  const names = Array.from({ length: 200 }, (_, i) => `ASSET${i}`);
  const insert = sqlite.prepare("INSERT INTO dispenser_stats (asset, active_dispensers) VALUES (?, 1)");
  for (const name of [...names, "UNLISTED"]) insert.run(name);

  const res = await handleAssets(
    new Request(`https://api.xcpdex.com/assets?limit=100&assets=${names.join(",")}`),
    db
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { total: number; assets: { asset: string }[] };
  assert.equal(body.total, 200);
  assert.equal(body.assets.length, 100);
  assert.ok(body.assets.every((row) => names.includes(row.asset)));

  // An empty filter still means "none of them", not "all of them".
  const empty = await handleAssets(new Request("https://api.xcpdex.com/assets?assets="), db);
  assert.equal(((await empty.json()) as { total: number }).total, 0);
  sqlite.close();
});

test("/mempool names the dispenser a seller is closing, and does not mistake a refill for one", async () => {
  const { sqlite, db } = cacheFixture();
  const originalFetch = globalThis.fetch;
  try {
    const update = (tx_hash: string, dispenser: string, status: number) => ({
      event: "DISPENSER_UPDATE", tx_hash, timestamp: 100, params: { asset: "XCP", source: "seller", status, tx_hash: dispenser },
    });
    globalThis.fetch = async () =>
      Response.json({
        result: [
          update("close", "disp1", 11),
          update("refill", "disp2", 0),
          // A buy that empties a dispenser closes it too, and stays a buy: events come newest first.
          { event: "DISPENSE", tx_hash: "buy", timestamp: 100, params: { asset: "XCP", dispenser_tx_hash: "disp3" } },
          update("buy", "disp3", 10),
        ],
      });
    const res = await handleMempool(
      new Request("https://api.xcpdex.com/mempool?kind=dispense,dispenser"),
      { CP_API_BASE: "https://core.test", DB: db }
    );
    const body = (await res.json()) as { entries: { tx_hash: string; kind: string; dispenser_tx_hash: string; dispenser_closing: boolean }[] };
    assert.deepEqual(
      body.entries.map((e) => [e.tx_hash, e.kind, e.dispenser_tx_hash, e.dispenser_closing]),
      [["close", "dispenser", "disp1", true], ["refill", "dispenser", "disp2", false], ["buy", "dispense", "disp3", false]]
    );
  } finally {
    globalThis.fetch = originalFetch;
    sqlite.close();
  }
});

test("/mempool normalizes quantities when more than 100 assets are pending", async () => {
  const { sqlite, db } = cacheFixture();
  const insert = sqlite.prepare("INSERT INTO assets (asset, divisible) VALUES (?, 1)");
  for (let i = 0; i < 150; i++) insert.run(`ASSET${i}`);
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      Response.json({
        result: Array.from({ length: 150 }, (_, i) => ({
          event: "DISPENSE",
          tx_hash: `tx${i}`,
          timestamp: 100,
          params: { asset: `ASSET${i}`, dispenser_tx_hash: `disp${i}`, dispense_quantity: 250000000 },
        })),
      });
    const res = await handleMempool(
      new Request("https://api.xcpdex.com/mempool?limit=500"),
      { CP_API_BASE: "https://core.test", DB: db }
    );
    const body = (await res.json()) as { entries: { give_quantity_normalized: number | null }[] };
    assert.equal(body.entries.length, 150);
    assert.ok(body.entries.every((entry) => entry.give_quantity_normalized === 2.5));
  } finally {
    globalThis.fetch = originalFetch;
    sqlite.close();
  }
});
