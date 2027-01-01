export const MAX_D1_CACHE_BODY_BYTES = 1_000_000;

export interface D1CacheHit {
  body: string;
  expiresAt: number;
  remaining: number;
}

function primaryCacheDb(db: D1Database): D1Database | D1DatabaseSession {
  return typeof db.withSession === "function" ? db.withSession("first-primary") : db;
}

/** Point-lookup a still-fresh entry from the shared D1 response cache. */
export async function readD1Cache(
  db: D1Database,
  cacheKey: string,
  now: () => number = () => Math.floor(Date.now() / 1000),
): Promise<D1CacheHit | null> {
  const cacheDb = primaryCacheDb(db);
  const hit = await cacheDb
    .prepare(`SELECT body, expires_at FROM analytics_response_cache WHERE cache_key = ?`)
    .bind(cacheKey)
    .first<{ body: string; expires_at: number }>()
    .catch(() => null);
  if (!hit) return null;
  const remaining = hit.expires_at - now();
  if (remaining <= 0) return null;
  return { body: hit.body, expiresAt: hit.expires_at, remaining };
}

/** Store a bounded payload in the shared D1 response cache. Storage failures
 * never break public read availability. */
export async function writeD1Cache(
  db: D1Database,
  cacheKey: string,
  body: string,
  expiresAt: number,
  maxBytes: number = MAX_D1_CACHE_BODY_BYTES,
): Promise<boolean> {
  if (new TextEncoder().encode(body).byteLength > maxBytes) return false;
  const cacheDb = primaryCacheDb(db);
  try {
    await cacheDb
      .prepare(
        `INSERT INTO analytics_response_cache(cache_key, body, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET body=excluded.body, expires_at=excluded.expires_at`
      )
      .bind(cacheKey, body, expiresAt)
      .run();
    return true;
  } catch {
    return false;
  }
}

const COUNT_TTL_SECONDS = 600;

/**
 * An exact total that reads every matching row, counted once per filter rather
 * than once per page of it. `key` must be built from validated filter values
 * only, never from a raw query string, so the number of entries stays bounded.
 */
export async function cachedCount(
  db: D1Database,
  key: string,
  count: D1PreparedStatement,
  now: () => number = () => Math.floor(Date.now() / 1000),
): Promise<number> {
  const cacheKey = `count/v1/${key}`;
  const hit = await readD1Cache(db, cacheKey, now);
  if (hit) return Number(hit.body);
  const startedAt = now();
  const total = (await count.first<{ total: number }>())?.total ?? 0;
  await writeD1Cache(db, cacheKey, String(total), startedAt + COUNT_TTL_SECONDS);
  return total;
}

/** Bounded deletion of expired rows from analytics_response_cache.
 * Uses idx_analytics_response_cache_expires so each cron sweep touches only
 * expired entries up to `batchLimit`. */
export async function pruneExpiredD1Cache(
  db: D1Database,
  now: number = Math.floor(Date.now() / 1000),
  batchLimit: number = 500,
): Promise<number> {
  const result = await db
    .prepare(
      `DELETE FROM analytics_response_cache
       WHERE cache_key IN (
         SELECT cache_key FROM analytics_response_cache
         WHERE expires_at <= ?
         LIMIT ?
       )`
    )
    .bind(now, batchLimit)
    .run();
  return result.meta.changes ?? 0;
}
