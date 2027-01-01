/**
 * Emit a Cache-Control header using the route's own freshness bound.
 *
 * Historically `?_block=` overrode `defaultTtl` to 3600s, which amplified stale
 * D1 cache hits (whose keys omit `_block`), `/mempool` fallbacks, and reorg/sweep
 * updates into 1-hour edge pins. `caches.default` already collapses per-colo
 * traffic at each route's `defaultTtl`, so `_block` is ignored here.
 */
export function cacheControl(_url: URL, defaultTtl: number, _blockTtl?: number): string {
  const ttl = Math.max(0, Math.floor(defaultTtl));
  return ttl > 0 ? `public, max-age=${ttl}` : "no-store";
}

/**
 * How long a list may be kept. One row and a total is a page asking only how
 * many there are, and counting reads every matching row, so that keeps longer.
 */
export function listCacheControl(url: URL, defaultTtl: number): string {
  const counting = url.searchParams.get("limit") === "1" && url.searchParams.get("count") !== "0";
  return cacheControl(url, counting ? 600 : defaultTtl);
}

/** Allowlisted query parameters that legitimately change a public GET response.
 * Anything else (`_block`, `utm_*`, cache-busting probes) is stripped from the
 * `caches.default` key so unrelated parameters cannot fragment the edge cache
 * or force D1 reads. */
const EDGE_CACHE_ALLOWED_PARAMS = new Set([
  "asset",
  "assets",
  "base",
  "base_asset",
  "category",
  "count",
  "cursor",
  "depth",
  "end_time",
  "end_timestamp",
  "exact",
  "fillable",
  "from",
  "holders_limit",
  "include_hidden",
  "interval",
  "kind",
  "limit",
  "offset",
  "order",
  "q",
  "quote",
  "quote_asset",
  "section",
  "seller",
  "side",
  "sort",
  "source",
  "start_time",
  "start_timestamp",
  "status",
  "tag",
  "tag_type",
  "ticker_id",
  "timeframe",
  "to",
  "type",
  "venue",
]);

/** Build a canonical `caches.default` URL for a public GET request: sorted
 * allowlisted query parameters plus the accounting version tag. */
export function canonicalEdgeCacheUrl(requestUrl: string): string {
  const input = new URL(requestUrl);
  const canonical = new URL(input.origin + input.pathname);
  const kept: [string, string][] = [];
  for (const [key, value] of input.searchParams.entries()) {
    if (EDGE_CACHE_ALLOWED_PARAMS.has(key)) {
      kept.push([key, value]);
    }
  }
  kept.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  for (const [key, value] of kept) {
    canonical.searchParams.append(key, value);
  }
  canonical.searchParams.set("__accounting", "2");
  return canonical.toString();
}

/** True only when `Cache-Control` explicitly permits shared caching with a
 * positive max-age or s-maxage. Rejects `max-age=0`, `no-store`, and `private`. */
export function isCacheableControl(control: string | null): boolean {
  if (!control) return false;
  if (/\b(no-store|no-cache|private)\b/i.test(control)) return false;
  const sMaxAge = control.match(/\bs-maxage=(\d+)/i);
  if (sMaxAge) return Number(sMaxAge[1]) > 0;
  const maxAge = control.match(/\bmax-age=(\d+)/i);
  return maxAge !== null && Number(maxAge[1]) > 0;
}
