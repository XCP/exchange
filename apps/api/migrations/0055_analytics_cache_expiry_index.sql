-- Secondary index on expires_at so periodic pruning deletes expired entries
-- without full-scanning analytics_response_cache. On a WITHOUT ROWID table the
-- index leaf carries the primary key (cache_key), making expiry selection a
-- covering index scan.
CREATE INDEX IF NOT EXISTS idx_analytics_response_cache_expires
  ON analytics_response_cache(expires_at);
