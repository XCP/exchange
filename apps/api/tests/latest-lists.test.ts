import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { handleDispensersLatest } from "../src/routes/dispensers-latest";
import { handleOrdersLatest } from "../src/routes/orders-latest";
import { handleTags } from "../src/routes/tags";
import { handleTradesLatest } from "../src/routes/trades-latest";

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
});
