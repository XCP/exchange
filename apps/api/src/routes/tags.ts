import { readD1Cache, writeD1Cache } from "../lib/d1-cache";
export async function handleAssetTags(request: Request, db: D1Database, asset: string): Promise<Response> {
  const rows = await db
    .prepare(
      `SELECT t.slug, t.name, t.tag_type FROM tag_assets ta JOIN tags t ON ta.tag_id = t.id WHERE ta.asset = ? ORDER BY t.tag_type`
    )
    .bind(asset.toUpperCase())
    .all();
  return Response.json(
    { tags: rows.results },
    { headers: { "Cache-Control": "public, max-age=3600" } }
  );
}

const TTL = 3600;

/**
 * Counted the way /orders/latest?fillable=1 and /dispensers/latest list them,
 * so the number beside a collection is how many rows choosing it gives. The
 * picture is the asset of its own that has changed hands most.
 */
const COLLECTIONS_SQL = `
  WITH open_orders AS (
    SELECT ta.tag_id, COUNT(*) AS n FROM orders o
    JOIN tag_assets ta ON ta.asset = o.base_asset
    LEFT JOIN pair_stats ps ON ps.pair = o.pair
    WHERE o.status = 'open' AND o.base_asset != 'BTC' AND o.quote_asset != 'BTC'
      AND o.remaining > o.amount * 0.01 AND COALESCE(ps.hidden, 0) = 0
    GROUP BY ta.tag_id
  ), open_dispensers AS (
    SELECT ta.tag_id, COUNT(*) AS n FROM dispensers d JOIN tag_assets ta ON ta.asset = d.asset
    WHERE d.status < 10 AND d.asset NOT IN (SELECT asset FROM dispenser_stats WHERE hidden = 1)
    GROUP BY ta.tag_id
  ), covers AS (
    SELECT tag_id, asset, ROW_NUMBER() OVER (PARTITION BY tag_id ORDER BY SUM(trades) DESC, asset) AS place FROM (
      SELECT ta.tag_id, ta.asset, ps.total_trade_count AS trades FROM tag_assets ta JOIN pair_stats ps ON ps.base_asset = ta.asset
      UNION ALL SELECT ta.tag_id, ta.asset, 0 FROM tag_assets ta
    ) GROUP BY tag_id, asset
  )
  SELECT t.slug, t.name, t.tag_type, t.assets_count, COALESCE(o.n, 0) AS open_orders_count,
         COALESCE(d.n, 0) AS open_dispensers_count, c.asset AS icon_asset
  FROM tags t LEFT JOIN open_orders o ON o.tag_id = t.id LEFT JOIN open_dispensers d ON d.tag_id = t.id
  LEFT JOIN covers c ON c.tag_id = t.id AND c.place = 1
  WHERE t.tag_type = 'collection' ORDER BY t.name`;

export async function handleTags(request: Request, db: D1Database): Promise<Response> {
  const tagType = new URL(request.url).searchParams.get("type") ?? "collection";
  const reply = (body: string, ttl: number) =>
    new Response(body, { headers: { "content-type": "application/json", "Cache-Control": `public, max-age=${ttl}` } });

  if (tagType !== "collection") {
    const rows = await db
      .prepare(
        `SELECT slug, name, tag_type, assets_count, open_orders_count, open_dispensers_count
         FROM tags WHERE tag_type = ? ORDER BY name`
      )
      .bind(tagType)
      .all();
    return reply(JSON.stringify({ tags: rows.results }), TTL);
  }

  // Reads some 200,000 rows, so it is worked out once an hour for everyone.
  const key = "tags/v2/collection";
  const hit = await readD1Cache(db, key);
  if (hit) return reply(hit.body, Math.min(TTL, hit.remaining));
  const body = JSON.stringify({ tags: (await db.prepare(COLLECTIONS_SQL).all()).results });
  await writeD1Cache(db, key, body, Math.floor(Date.now() / 1000) + TTL);
  return reply(body, TTL);
}
