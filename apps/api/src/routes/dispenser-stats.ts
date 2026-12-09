import { isValidAssetParam } from "../lib/crawlers";
import { cacheControl } from "../utils/cache";
import { parseLimit, parseOffset } from "../utils/params";

const SUMMARY_TTL_SECONDS = 300;

interface DispenserSummary {
  total_dispensers: number;
  total_dispenses: number;
  total_btc_volume: number;
  unique_buyers: number;
}

async function getDispenserSummary(
  db: D1Database,
  includeHidden: boolean
): Promise<DispenserSummary> {
  const cacheKey = `dispenser-stats/summary/v1/${includeHidden ? "1" : "0"}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const cacheDb =
    typeof db.withSession === "function" ? db.withSession("first-primary") : db;
  const hit = await cacheDb
    .prepare(
      `SELECT body, expires_at FROM analytics_response_cache WHERE cache_key = ?`
    )
    .bind(cacheKey)
    .first<{ body: string; expires_at: number }>()
    .catch(() => null);
  if (hit && hit.expires_at > nowSec) {
    try {
      return JSON.parse(hit.body) as DispenserSummary;
    } catch {
      // fall through and rebuild
    }
  }

  const hiddenWhere = includeHidden ? "" : " WHERE hidden = 0";
  const dispHiddenWhere = includeHidden
    ? ""
    : " WHERE asset NOT IN (SELECT asset FROM dispenser_stats WHERE hidden = 1)";
  const [aggRes, buyersRes] = await db.batch([
    db.prepare(
      `SELECT
         COALESCE(SUM(active_dispensers), 0) AS total_dispensers,
         COALESCE(SUM(total_dispense_count), 0) AS total_dispenses,
         COALESCE(SUM(total_btc_spent), 0) AS total_btc_volume
       FROM dispenser_stats${hiddenWhere}`
    ),
    db.prepare(
      `SELECT COUNT(DISTINCT destination) AS unique_buyers FROM dispenses${dispHiddenWhere}`
    ),
  ]);
  const agg = aggRes.results[0] as
    | { total_dispensers: number; total_dispenses: number; total_btc_volume: number }
    | undefined;
  const buyers = buyersRes.results[0] as { unique_buyers: number } | undefined;
  const summary: DispenserSummary = {
    total_dispensers: agg?.total_dispensers ?? 0,
    total_dispenses: agg?.total_dispenses ?? 0,
    total_btc_volume: agg?.total_btc_volume ?? 0,
    unique_buyers: buyers?.unique_buyers ?? 0,
  };
  await cacheDb
    .prepare(
      `INSERT INTO analytics_response_cache(cache_key, body, expires_at) VALUES (?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET body=excluded.body, expires_at=excluded.expires_at`
    )
    .bind(cacheKey, JSON.stringify(summary), nowSec + SUMMARY_TTL_SECONDS)
    .run()
    .catch(() => {});
  return summary;
}

export async function handleDispenserStatsList(
  request: Request,
  db: D1Database
): Promise<Response> {
  const url = new URL(request.url);
  const sortCol = url.searchParams.get("sort") ?? "volume_24h";
  const allowedSorts = [
    "volume_24h", "volume_30d", "volume_1y", "total_btc_spent",
    "dispense_count_24h", "dispense_count_30d", "dispense_count_1y", "total_dispense_count",
    "price_change_24h", "price_change_30d", "price_change_1y",
    "active_dispensers", "cheapest_price", "total_available",
    "last_dispense_time", "unique_buyers",
  ];
  const sort = allowedSorts.includes(sortCol) ? sortCol : "volume_24h";
  const limit = parseLimit(url.searchParams.get("limit"), 50, 200);
  const offset = parseOffset(url.searchParams.get("offset"));
  const includeHidden = url.searchParams.get("include_hidden") === "1";
  const hiddenFilter = includeHidden ? "" : " AND ds.hidden = 0";
  const hiddenFilterCount = includeHidden ? "" : " AND hidden = 0";
  const order = url.searchParams.get("order") === "asc" ? "ASC" : "DESC";
  const tfParam = url.searchParams.get("timeframe");
  const tf = tfParam === "30d" || tfParam === "1y" || tfParam === "all" ? tfParam : "24h";
  const activityFilter = tf === "all" ? ` AND ds.total_dispense_count > 0` : ` AND ds.dispense_count_${tf} > 0`;
  const activityFilterCount = tf === "all" ? ` AND total_dispense_count > 0` : ` AND dispense_count_${tf} > 0`;

  const [[countResult, rows], summary] = await Promise.all([
    db.batch([
      db.prepare(
        `SELECT COUNT(*) as total FROM dispenser_stats WHERE active_dispensers > 0${hiddenFilterCount}${activityFilterCount}`
      ),
      db.prepare(
        `SELECT ds.asset, ds.asset_longname, ds.last_dispense_price, ds.last_dispense_time,
                ds.price_change_24h, ds.price_change_30d, ds.price_change_1y,
                ds.volume_24h, ds.volume_30d, ds.volume_1y,
                ds.high_24h, ds.low_24h, ds.high_30d, ds.low_30d, ds.high_1y, ds.low_1y,
                ds.dispense_count_24h, ds.dispense_count_30d, ds.dispense_count_1y,
                ds.active_dispensers, ds.total_available,
                ds.first_dispense_time, ds.updated_at,
                ds.total_btc_spent, ds.total_dispensed, ds.total_dispense_count,
                ds.unique_buyers, ds.unique_sellers, ds.total_dispensers_created, ds.avg_dispense_btc,
                (SELECT MIN(price) FROM dispensers
                 WHERE asset = ds.asset AND status < 10 AND price > 0 AND give_remaining > 0) AS cheapest_price,
                (SELECT SUM(price * give_remaining) / SUM(give_remaining) FROM dispensers
                 WHERE asset = ds.asset AND status < 10 AND price > 0 AND give_remaining > 0) AS avg_price
         FROM dispenser_stats ds
         WHERE ds.active_dispensers > 0${hiddenFilter}${activityFilter}
         ORDER BY ${sort} ${order}
         LIMIT ? OFFSET ?`
      ).bind(limit, offset),
    ]),
    getDispenserSummary(db, includeHidden),
  ]);

  const total =
    (countResult.results[0] as { total: number } | undefined)?.total ?? 0;

  return Response.json(
    {
      dispenser_markets: rows.results,
      total,
      limit,
      offset,
      summary,
    },
    { headers: { "Cache-Control": cacheControl(url, 60) } }
  );
}

export async function handleDispenserStats(
  url: URL,
  db: D1Database,
  asset: string
): Promise<Response> {
  if (!isValidAssetParam(asset)) {
    return Response.json({ error: "Invalid asset" }, { status: 400 });
  }
  const row = await db
    .prepare(
      `SELECT ds.asset, ds.last_dispense_price, ds.last_dispense_time,
              ds.price_change_24h, ds.price_change_30d, ds.price_change_1y,
              ds.volume_24h, ds.volume_30d, ds.volume_1y,
              ds.high_24h, ds.low_24h, ds.high_30d, ds.low_30d, ds.high_1y, ds.low_1y,
              ds.dispense_count_24h, ds.dispense_count_30d, ds.dispense_count_1y,
              ds.active_dispensers, ds.total_available,
              (SELECT MIN(price) FROM dispensers
               WHERE asset = ds.asset AND status < 10 AND price > 0 AND give_remaining > 0) AS cheapest_price,
              ds.first_dispense_time, ds.updated_at,
              ds.total_btc_spent, ds.total_dispensed, ds.total_dispense_count,
              ds.unique_buyers, ds.unique_sellers, ds.total_dispensers_created, ds.avg_dispense_btc,
              (SELECT SUM(price * give_remaining) / SUM(give_remaining) FROM dispensers
               WHERE asset = ds.asset AND status < 10 AND price > 0 AND give_remaining > 0) AS avg_price
       FROM dispenser_stats ds WHERE ds.asset = ?`
    )
    .bind(asset)
    .first();

  if (!row) {
    // Return empty stub so frontend doesn't error
    return Response.json(
      {
        asset,
        last_dispense_price: null,
        last_dispense_time: null,
        price_change_24h: 0,
        price_change_30d: 0,
        price_change_1y: 0,
        volume_24h: 0,
        volume_30d: 0,
        volume_1y: 0,
        high_24h: null,
        low_24h: null,
        high_30d: null,
        low_30d: null,
        high_1y: null,
        low_1y: null,
        dispense_count_24h: 0,
        dispense_count_30d: 0,
        dispense_count_1y: 0,
        active_dispensers: 0,
        total_available: 0,
        cheapest_price: null,
        first_dispense_time: null,
        updated_at: null,
        total_btc_spent: null,
        total_dispensed: null,
        total_dispense_count: null,
        unique_buyers: null,
        unique_sellers: null,
        total_dispensers_created: null,
        avg_dispense_btc: null,
      },
      { headers: { "Cache-Control": cacheControl(url, 300) } }
    );
  }

  return Response.json(row, {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
