import { cacheControl } from "../utils/cache";
import { parseLimit, parseOffset } from "../utils/params";

/**
 * The latest fills on the book and in pools across every market, newest first,
 * and as far back as anyone pages. `/trades/:pair` is one market's and
 * `/asset/:name/trades` one asset's; this is all of them, narrowed by
 * collection or side.
 *
 * `tx_hash` is the transaction that made the trade happen, which is the later
 * of the two.
 */
export async function handleTradesLatest(request: Request, db: D1Database): Promise<Response> {
  const url = new URL(request.url);
  const limit = parseLimit(url.searchParams.get("limit"), 50, 200);
  const offset = parseOffset(url.searchParams.get("offset"));
  const side = url.searchParams.get("side");
  const tag = url.searchParams.get("tag");

  const conditions = [`t.pair NOT IN (SELECT pair FROM pair_stats WHERE hidden = 1)`];
  const binds: (string | number)[] = [];
  if (side === "buy" || side === "sell") {
    conditions.push(`t.side = ?`);
    binds.push(side);
  }
  if (tag) {
    const row = await db
      .prepare(`SELECT id FROM tags WHERE slug = ? AND tag_type = ?`)
      .bind(tag, url.searchParams.get("tag_type") ?? "collection")
      .first<{ id: number }>();
    if (!row) {
      return Response.json({ trades: [], total: 0, limit, offset }, { headers: { "Cache-Control": cacheControl(url, 60) } });
    }
    conditions.push(`t.base_asset IN (SELECT asset FROM tag_assets WHERE tag_id = ?)`);
    binds.push(row.id);
  }

  const where = conditions.join(" AND ");
  const data = db
    .prepare(
      `SELECT t.id, t.source_type AS kind, t.block_index, t.block_time, t.tx1_hash AS tx_hash,
              t.base_asset, t.quote_asset, ps.base_asset_longname, ps.quote_asset_longname,
              t.side, t.price, t.amount, t.volume, t.taker
       FROM (SELECT t.id FROM trades t WHERE ${where} ORDER BY t.block_time DESC, t.id DESC LIMIT ? OFFSET ?) page
       CROSS JOIN trades t ON t.id = page.id LEFT JOIN pair_stats ps ON ps.pair = t.pair
       ORDER BY t.block_time DESC, t.id DESC`,
    )
    .bind(...binds, limit, offset);

  // Counting reads every matching row, so ask for it once and page with `count=0`.
  if (url.searchParams.get("count") === "0") {
    const { results } = await data.all();
    return Response.json({ trades: results, total: null, limit, offset }, { headers: { "Cache-Control": cacheControl(url, 60) } });
  }
  const [rows, count] = await db.batch([data, db.prepare(`SELECT COUNT(*) AS total FROM trades t WHERE ${where}`).bind(...binds)]);
  return Response.json(
    { trades: rows.results, total: (count.results[0] as { total: number }).total, limit, offset },
    { headers: { "Cache-Control": cacheControl(url, 600) } },
  );
}
