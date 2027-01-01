import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { handleAnalytics } from "../src/routes/analytics";
import { handleAssetTrades } from "../src/routes/asset-trades";
import { handleDispensersLatest, handleDispensesLatest } from "../src/routes/dispensers-latest";
import { handleOrdersLatest } from "../src/routes/orders-latest";
import { handlePool, handlePools } from "../src/routes/pools";
import { handlePortfolioValues } from "../src/routes/portfolio";
import { handleGetSwaps } from "../src/routes/swaps";
import { handleTags } from "../src/routes/tags";
import { handleTradesLatest } from "../src/routes/trades-latest";
import { handleTrending } from "../src/routes/trending";

/** The lists the site pages through, against the real migrations. */
function database(): { raw: DatabaseSync; db: D1Database } {
  const raw = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").filter((n) => n.endsWith(".sql")).sort()) {
    try {
      raw.exec(readFileSync(`migrations/${name}`, "utf8"));
    } catch (error) {
      // Known: see KNOWN_REPLAY_BREAKS in query-plans.test.ts.
      if (!/duplicate column name: reserve_a_before/.test(String(error))) throw error;
    }
  }
  const prepare = (sql: string) => {
    let args: never[] = [];
    const statement = {
      bind(...values: unknown[]) { args = values as never[]; return statement; },
      async all() { return { results: raw.prepare(sql).all(...args) }; },
      async first() { return raw.prepare(sql).get(...args) ?? null; },
      async run() { raw.prepare(sql).run(...args); return { success: true, meta: { changes: 0 } }; },
    };
    return statement;
  };
  const db = { prepare, async batch(list: ReturnType<typeof prepare>[]) { return Promise.all(list.map((s) => s.all())); } };
  return { raw, db: db as unknown as D1Database };
}

/** A row with every required column filled, so a test says only what it is about. */
function insert(raw: DatabaseSync, table: string, values: Record<string, unknown>) {
  const columns = raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[];
  const row: Record<string, unknown> = {};
  for (const c of columns) if (c.notnull && c.dflt_value === null) row[c.name] = /INT|REAL/i.test(c.type) ? 1 : "x";
  Object.assign(row, values);
  const names = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${names.join(",")}) VALUES (${names.map(() => "?").join(",")})`).run(...(Object.values(row) as never[]));
}

function seeded() {
  const { raw, db } = database();
  insert(raw, "tags", { id: 1, slug: "rare-pepe", name: "Rare Pepe", tag_type: "collection" });
  insert(raw, "tags", { id: 2, slug: "frogs", name: "Frogs", tag_type: "collection" });
  for (const [tag_id, asset] of [[1, "PEPECASH"], [1, "RAREPEPE"], [2, "RAREPEPE"]] as const) insert(raw, "tag_assets", { tag_id, asset });
  return { raw, db };
}
const read = async (response: Promise<Response>) => (await response).json() as Promise<Record<string, never[]> & { total: number }>;
const ask = (path: string) => new Request(`https://api.example${path}`);
const order = (raw: DatabaseSync, tx_hash: string, base_asset: string, quote_asset: string, more: Record<string, unknown> = {}) =>
  insert(raw, "orders", { tx_hash, pair: `${base_asset}_${quote_asset}`, base_asset, quote_asset, side: "ask", amount: 100, remaining: 100, status: "open", expire_index: null, ...more });

describe("lists that page", () => {
  it("counts and pages only the orders that can be filled, each one once", async () => {
    const { raw, db } = seeded();
    order(raw, "never-expires", "RAREPEPE", "XCP");
    order(raw, "second", "RAREPEPE", "XCP", { expire_index: 9 });
    order(raw, "for-bitcoin", "RAREPEPE", "BTC");
    order(raw, "crumb", "RAREPEPE", "XCP", { remaining: 0.5 });
    order(raw, "priced-in-pepecash", "OTHER", "PEPECASH");
    const all = await read(handleOrdersLatest(ask("/orders/latest?status=open&fillable=1"), db));
    // RAREPEPE is in two collections and is still one row; the newest is first within a block.
    assert.deepEqual(all.orders.map((o: { tx_hash: string }) => o.tx_hash), ["priced-in-pepecash", "second", "never-expires"]);
    assert.equal(all.total, 3);
    const pages: unknown[] = [];
    for (const offset of [0, 1, 2]) pages.push(...(await read(handleOrdersLatest(ask(`/orders/latest?status=open&fillable=1&count=0&limit=1&offset=${offset}`), db))).orders);
    assert.deepEqual(pages, all.orders);
    const tagged = await read(handleOrdersLatest(ask("/orders/latest?status=open&fillable=1&tag=rare-pepe"), db));
    assert.equal(tagged.total, 2, "what an order is priced in does not put it in a collection");
    assert.equal((await read(handleOrdersLatest(ask("/orders/latest?status=open"), db))).orders.length, 5);
  });

  it("lists matches by collection and side", async () => {
    const { raw, db } = seeded();
    const trade = (match_id: string, base_asset: string, quote_asset: string, side: string, block_time: number) =>
      insert(raw, "trades", { match_id, pair: `${base_asset}_${quote_asset}`, base_asset, quote_asset, side, block_time, tx1_hash: match_id });
    trade("old", "RAREPEPE", "XCP", "sell", 1);
    trade("new", "RAREPEPE", "XCP", "buy", 3);
    trade("other", "OTHER", "PEPECASH", "buy", 2);
    trade("hidden", "SPAM", "XCP", "buy", 4);
    insert(raw, "pair_stats", { pair: "SPAM_XCP", base_asset: "SPAM", quote_asset: "XCP", hidden: 1 });
    const hashes = async (query: string) => (await read(handleTradesLatest(ask(`/trades/latest${query}`), db)));
    assert.deepEqual((await hashes("")).trades.map((t: { tx_hash: string }) => t.tx_hash), ["new", "other", "old"]);
    const pepes = await hashes("?tag=rare-pepe");
    assert.deepEqual([pepes.trades.map((t: { tx_hash: string }) => t.tx_hash), pepes.total], [["new", "old"], 2]);
    assert.equal((await hashes("?tag=rare-pepe&side=sell")).total, 1);
    assert.deepEqual([(await hashes("?tag=nope")).total, (await hashes("?count=0")).total], [0, null]);
  });

  it("gives each collection the count its list has, and a picture", async () => {
    const { raw, db } = seeded();
    order(raw, "a", "RAREPEPE", "XCP");
    order(raw, "b", "OTHER", "PEPECASH");
    order(raw, "c", "RAREPEPE", "BTC");
    insert(raw, "dispensers", { tx_hash: "d", asset: "PEPECASH", status: 0 });
    insert(raw, "pair_stats", { pair: "RAREPEPE_XCP", base_asset: "RAREPEPE", quote_asset: "XCP", total_trade_count: 5 });
    const { tags } = await read(handleTags(ask("/tags"), db)) as unknown as { tags: { slug: string; open_orders_count: number; open_dispensers_count: number; icon_asset: string }[] };
    for (const t of tags) {
      assert.equal((await read(handleOrdersLatest(ask(`/orders/latest?status=open&fillable=1&tag=${t.slug}`), db))).total, t.open_orders_count);
      assert.equal((await read(handleDispensersLatest(ask(`/dispensers/latest?status=open&tag=${t.slug}`), db))).total, t.open_dispensers_count);
      assert.equal(t.icon_asset, "RAREPEPE");
    }
    // The second read comes from the shared cache rather than counting again.
    raw.exec("DELETE FROM orders");
    assert.deepEqual((await read(handleTags(ask("/tags"), db))).tags, tags);
  });

  it("keeps to the asset named on its own page, and finds similar ones in a search", async () => {
    const { raw, db } = seeded();
    order(raw, "lore", "RAREPEPELORE", "XCP");
    insert(raw, "dispensers", { tx_hash: "d", asset: "RAREPEPELORE", status: 0 });
    insert(raw, "dispenses", { tx_hash: "e", asset: "RAREPEPELORE", dispense_quantity: 1 });
    for (const [list, path, handle] of [["orders", "/orders/latest?base_asset", handleOrdersLatest], ["dispensers", "/dispensers/latest?asset", handleDispensersLatest], ["dispenses", "/dispenses/latest?asset", handleDispensesLatest]] as const) {
      assert.equal((await read(handle(ask(`${path}=RAREPEPE&exact=1`), db)))[list].length, 0, list);
      assert.equal((await read(handle(ask(`${path}=RAREPEPE`), db)))[list].length, 1, list);
    }
  });

  it("merges an asset's trades on both sides with its sales, newest first, across pages", async () => {
    const { raw, db } = seeded();
    const trade = (id: number, base_asset: string, quote_asset: string, source_type: string) =>
      insert(raw, "trades", { id, match_id: `t${id}`, pair: `${base_asset}_${quote_asset}`, base_asset, quote_asset, source_type, side: "buy", price: 4, amount: 2, volume: 8, block_time: Math.ceil(id / 3), block_index: Math.ceil(id / 3), tx0_hash: `t${id}`, tx1_hash: `t${id}` });
    for (let id = 1; id <= 12; id++) trade(id, id % 2 ? "RAREPEPE" : "OTHER", id % 2 ? "XCP" : "RAREPEPE", id % 4 ? "order" : "pool");
    for (let id = 1; id <= 5; id++) insert(raw, "dispenses", { id, tx_hash: `e${id}`, asset: "RAREPEPE", dispense_quantity: 1, block_time: id, block_index: id });
    const feed = async (query: string) => (await read(handleAssetTrades(ask(`/asset/RAREPEPE/trades${query}`), db, "RAREPEPE"))).trades as { tx_hash: string; side: string; price: number; amount: number }[];
    const whole = await feed("?limit=50");
    assert.equal(whole.length, 17);
    const paged: unknown[] = [];
    for (let offset = 0; offset < 17; offset += 4) paged.push(...(await feed(`?limit=4&offset=${offset}`)));
    assert.deepEqual(paged, whole);
    const [as_base, as_quote] = [whole.find((t) => t.tx_hash === "t11")!, whole.find((t) => t.tx_hash === "t10")!];
    assert.deepEqual([as_base.side, as_base.price, as_base.amount, as_quote.side, as_quote.price, as_quote.amount], ["buy", 4, 2, "sell", 0.25, 8]);
    assert.deepEqual([(await feed("?venue=dex")).length, (await feed("?venue=dispensers")).length], [12, 5]);
  });

  it("finds a page by index rather than by reading the whole ledger", async () => {
    const { raw, db } = seeded();
    const asked: string[] = [];
    const watched = { ...(db as object), prepare(sql: string) { asked.push(sql); return db.prepare(sql); } } as unknown as D1Database;
    const plan = async (respond: () => Promise<Response>) => {
      asked.length = 0;
      await respond();
      return (raw.prepare(`EXPLAIN QUERY PLAN ${asked.find((sql) => /LIMIT \?/.test(sql))}`).all() as { detail: string }[]).map((r) => r.detail).join("\n");
    };
    insert(raw, "dispenses", { tx_hash: "e", asset: "RAREPEPE", dispense_quantity: 1 });
    assert.ok((await plan(() => handleDispensesLatest(ask("/dispenses/latest?asset=RAREPEPE&exact=1&count=0"), watched))).includes("idx_dispenses_asset_time"));
    assert.ok((await plan(() => handleDispensesLatest(ask("/dispenses/latest?count=0"), watched))).includes("idx_dispenses_block"));
    assert.ok((await plan(() => handleOrdersLatest(ask("/orders/latest?status=expired&sort=expire_index:desc&count=0"), watched))).includes("idx_orders_status_expire"));
    const feed = await plan(() => handleAssetTrades(ask("/asset/RAREPEPE/trades"), watched, "RAREPEPE"));
    for (const index of ["idx_trades_base_asset", "idx_trades_quote_asset", "idx_dispenses_asset_time"]) assert.ok(feed.includes(index), feed);
  });
});

/** The same database, noting each statement it runs and what was bound to it. */
function watch(db: D1Database) {
  const ran: { sql: string; args: unknown[] }[] = [];
  const watched = { ...(db as object), prepare(sql: string) {
    const statement = db.prepare(sql) as unknown as Record<string, (...args: unknown[]) => unknown>;
    let args: unknown[] = [];
    const noted = {
      bind(...values: unknown[]) { args = values; statement.bind(...values); return noted; },
      ...Object.fromEntries(["all", "first", "run"].map((how) => [how, () => { ran.push({ sql, args }); return statement[how](); }])),
    };
    return noted;
  } } as unknown as D1Database;
  return { watched, ran };
}

describe("queries anyone can send", () => {
  it("never runs an unbounded list for a negative or meaningless limit", async () => {
    const { raw, db } = seeded();
    insert(raw, "pools", { lp_asset: "A1", pair: "RAREPEPE_XCP", asset_a: "RAREPEPE", asset_b: "XCP" });
    for (let i = 0; i < 12; i++) insert(raw, "pair_stats", { pair: `P${i}_XCP`, base_asset: `P${i}`, quote_asset: "XCP", trade_count_24h: 1 });
    for (const bad of ["-1", "NaN", "x"]) {
      const { watched, ran } = watch(db);
      const query = `?limit=${bad}&holders_limit=${bad}&offset=${bad}`;
      await handleAssetTrades(ask(`/asset/RAREPEPE/trades${query}`), watched, "RAREPEPE");
      await handlePools(ask(`/pools${query}`), watched);
      await handlePool(new URL(`https://api.example/pools/A1${query}`), watched, "A1");
      await handleGetSwaps(ask(`/swaps${query}`), watched);
      assert.ok(ran.length >= 4);
      for (const { sql, args } of ran) assert.ok(args.every((v) => typeof v !== "number" || v >= 0), `${sql} ${JSON.stringify(args)}`);
      assert.equal((await read(handleTrending(ask(`/trending${query}`), db))).trending.length, 10);
    }
  });

  it("counts a list once however many of its pages are asked for", async () => {
    const { raw, db } = seeded();
    for (let i = 0; i < 3; i++) {
      insert(raw, "trades", { match_id: `t${i}`, pair: "RAREPEPE_XCP", base_asset: "RAREPEPE", quote_asset: "XCP", side: "buy" });
      insert(raw, "dispenses", { tx_hash: `e${i}`, asset: "RAREPEPE", dispense_quantity: 1 });
      insert(raw, "dispensers", { tx_hash: `d${i}`, asset: "RAREPEPE", status: 0 });
      order(raw, `o${i}`, "RAREPEPE", "XCP");
    }
    for (const [path, handle] of [
      ["/trades/latest?limit=1", handleTradesLatest], ["/trades/latest?limit=1&tag=rare-pepe&side=buy", handleTradesLatest],
      ["/dispenses/latest?limit=1", handleDispensesLatest], ["/dispensers/latest?limit=1&status=open", handleDispensersLatest],
      ["/orders/latest?limit=1&status=open&fillable=1", handleOrdersLatest],
    ] as const) {
      const { watched, ran } = watch(db);
      for (const offset of [0, 1, 2]) assert.equal((await read(handle(ask(`${path}&offset=${offset}`), watched))).total, 3, path);
      assert.equal(ran.filter(({ sql }) => /COUNT\(\*\)/.test(sql)).length, 1, path);
    }
    // Different filters have different totals, and a name searched for is always counted.
    assert.equal((await read(handleTradesLatest(ask("/trades/latest?side=sell"), db))).total, 0);
    assert.equal((await read(handleDispensesLatest(ask("/dispenses/latest?asset=OTHER&exact=1"), db))).total, 0);
  });

  it("turns away a side, currency or collection there is not, before reading anything large", async () => {
    const { db } = seeded();
    const { watched, ran } = watch(db);
    assert.equal((await handleTradesLatest(ask("/trades/latest?side=up"), watched)).status, 400);
    assert.equal((await handleAnalytics(ask("/analytics?section=traders&quote_asset=NOPE"), watched)).status, 400);
    assert.equal(ran.length, 0);
    assert.equal((await handleAnalytics(ask("/analytics?section=traders&tag=nope"), watched)).status, 404);
    assert.equal(ran.length, 1);
  });

  it("works a collection's figures out once, whatever else the query says", async () => {
    const { db } = seeded();
    const { watched, ran } = watch(db);
    for (const extra of ["", "&x=1", "&quote_asset=XCP", "&timeframe=junk"]) {
      assert.equal((await handleAnalytics(ask(`/analytics?section=summary&tag=rare-pepe${extra}`), watched)).status, 200);
    }
    assert.equal(ran.filter(({ sql }) => /INSERT INTO analytics_response_cache/.test(sql)).length, 1);
  });
});

describe("what a wallet's tokens are worth", () => {
  it("answers for each thing held from its own markets, and says nothing of the rest", async () => {
    const { raw, db } = database();
    insert(raw, "pair_stats", { pair: "CARD_XCP", base_asset: "CARD", quote_asset: "XCP", last_price: 5, last_trade_time: 100 });
    insert(raw, "pair_stats", { pair: "OTHER_XCP", base_asset: "OTHER", quote_asset: "XCP", last_price: 9, last_trade_time: 100 });
    insert(raw, "dispenser_stats", { asset: "COIN", last_dispense_price: 0.01, last_dispense_time: 90, active_dispensers: 1, cheapest_price: 0.02 });
    insert(raw, "dispenser_stats", { asset: "CARD", last_dispense_price: null, active_dispensers: 0, cheapest_price: 0.5 });
    for (const [tx, price, status, side] of [["a", 7, "open", "ask"], ["b", 6, "open", "ask"], ["c", 1, "filled", "ask"], ["d", 2, "open", "bid"]] as const) {
      insert(raw, "orders", { tx_hash: tx, pair: "CARD_XCP", base_asset: "CARD", quote_asset: "XCP", price, status, side });
    }
    const real = { fetch: globalThis.fetch, caches: (globalThis as { caches?: unknown }).caches };
    globalThis.fetch = (async () => Response.json({ result: ["CARD", "COIN", "UNSOLD"].map((asset) => ({ asset, quantity_normalized: "1" })), next_cursor: null })) as typeof fetch;
    (globalThis as { caches?: unknown }).caches = { default: { match: async () => undefined, put: async () => undefined } };
    try {
      const res = await handlePortfolioValues(new Request("https://api.test/"), db, "https://node.test", "1BoatSLRHtKNngkdXEeobR76b53LETtpyT");
      const { asset_count, values } = (await res.json()) as { asset_count: number; values: Record<string, unknown>[] };
      assert.equal(asset_count, 3);
      assert.deepEqual(values.map((v) => v.asset).sort(), ["CARD", "COIN"]);
      const [card, coin] = ["CARD", "COIN"].map((a) => values.find((v) => v.asset === a)!);
      assert.deepEqual([card.xcp_price, card.order_floor, card.dispenser_floor], [5, 6, null], "the cheapest open ask, and no closed dispenser");
      assert.deepEqual([coin.dispense_price, coin.dispenser_floor, coin.order_floor], [0.01, 0.02, null]);
    } finally {
      globalThis.fetch = real.fetch;
      (globalThis as { caches?: unknown }).caches = real.caches;
    }
  });
});
