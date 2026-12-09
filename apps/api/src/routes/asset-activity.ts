import { isValidAssetParam } from "../lib/crawlers";
import { readD1Cache, writeD1Cache } from "../lib/d1-cache";
import { cacheControl } from "../utils/cache";

/** Bounded allowlist of high-volume currency assets whose 5-table activity
 * rollup is expensive enough to share in D1 across Cloudflare colos. */
const D1_CACHED_ACTIVITY_ASSETS = new Set([
  "XCP",
  "BTC",
  "PEPECASH",
  "BITCRYSTALS",
  "BITCORN",
  "FLDC",
  "SJCX",
  "GEMZ",
]);
const ACTIVITY_D1_TTL_SECONDS = 1800;

export async function handleAssetActivity(
  request: Request,
  db: D1Database,
  asset: string
): Promise<Response> {
  if (!isValidAssetParam(asset)) {
    return Response.json({ error: "Invalid asset" }, { status: 400 });
  }
  const url = new URL(request.url);
  const upper = asset.toUpperCase();
  const cacheKey = D1_CACHED_ACTIVITY_ASSETS.has(upper)
    ? `asset-activity/v1/${upper}`
    : null;

  if (cacheKey) {
    const hit = await readD1Cache(db, cacheKey);
    if (hit) {
      return new Response(hit.body, {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": cacheControl(url, Math.min(300, hit.remaining)),
          "X-Activity-Cache": "HIT",
        },
      });
    }
  }

  const startedAt = Math.floor(Date.now() / 1000);
  // Split base/quote predicates so each UNION arm seeks its dedicated index
  // (`idx_trades_base_asset`, `idx_trades_quote_asset`, `idx_orders_base_asset`,
  // `idx_orders_quote_asset`) rather than forcing an OR scan.
  const query = `
    SELECT day,
      SUM(trades) as trades,
      SUM(dispenses) as dispenses,
      SUM(orders_placed) as orders_placed,
      SUM(dispensers_created) as dispensers_created,
      SUM(sends) as sends
    FROM (
      SELECT DATE(block_time, 'unixepoch') as day, COUNT(*) as trades, 0 as dispenses, 0 as orders_placed, 0 as dispensers_created, 0 as sends
      FROM trades WHERE base_asset = ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, COUNT(*), 0, 0, 0, 0
      FROM trades WHERE quote_asset = ? AND base_asset <> ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, COUNT(*), 0, 0, 0
      FROM dispenses WHERE asset = ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, 0, COUNT(*), 0, 0
      FROM orders WHERE base_asset = ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, 0, COUNT(*), 0, 0
      FROM orders WHERE quote_asset = ? AND base_asset <> ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, 0, 0, COUNT(*), 0
      FROM dispensers WHERE asset = ?
      GROUP BY day
      UNION ALL
      SELECT DATE(block_time, 'unixepoch') as day, 0, 0, 0, 0, COUNT(*)
      FROM sends WHERE asset = ?
      GROUP BY day
    )
    GROUP BY day
    ORDER BY day
  `;

  const result = await db
    .prepare(query)
    .bind(upper, upper, upper, upper, upper, upper, upper, upper, upper)
    .all();

  const payload = JSON.stringify({ activity: result.results });
  if (cacheKey) {
    await writeD1Cache(db, cacheKey, payload, startedAt + ACTIVITY_D1_TTL_SECONDS);
  }

  return new Response(payload, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cacheControl(url, 300),
    },
  });
}
