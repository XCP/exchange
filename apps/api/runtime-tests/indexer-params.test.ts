import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import worker, { type Env } from "../src/index";

it("reads the default pages for a meaningless page count, and never calls the backfill finished", async () => {
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE indexer_state(key TEXT PRIMARY KEY, value TEXT)"),
    env.DB.prepare("CREATE TABLE trades(id INTEGER PRIMARY KEY)"),
    env.DB.prepare("INSERT INTO indexer_state VALUES('indexer_mode', 'BACKFILL_TRADES')"),
  ]);
  const original = globalThis.fetch;
  let asked = 0;
  // A node that is out of reach: the import has to fail, not move on without it.
  globalThis.fetch = async () => { asked++; return Response.json({}, { status: 404 }); };
  try {
    for (const pages of ["nope", "-1", "0"]) {
      const ctx = createExecutionContext();
      const token = "test";
      await env.DB.prepare("INSERT OR REPLACE INTO indexer_state VALUES('trade_backfill_total', '1')").run();
      const response = await worker.fetch(new Request(`https://api.xcpdex.com/indexer/backfill?pages=${pages}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      }), { ...env, INDEXER_TOKEN: token } as Env, ctx);
      await waitOnExecutionContext(ctx);
      expect(response.status).toBe(500);
      const mode = await env.DB.prepare("SELECT value FROM indexer_state WHERE key = 'indexer_mode'").first<{ value: string }>();
      expect(mode?.value).toBe("BACKFILL_TRADES");
    }
    expect(asked).toBe(3);
  } finally { globalThis.fetch = original; }
});
