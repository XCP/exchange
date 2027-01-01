import { MAX_D1_CACHE_BODY_BYTES, readD1Cache, writeD1Cache } from "./d1-cache";

const TTL_SECONDS = 3600;

/** Canonical, bounded public variants only. Arbitrary tags/quote assets never
 * create database cache entries. Raw URL ordering, aliases and unused params
 * must not cause another global aggregate. */
export function analyticsCacheKey(request: Request): string | null {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.pathname !== "/analytics" || url.searchParams.get("tag")) return null;
  const rawTimeframe = url.searchParams.get("timeframe");
  const timeframe = rawTimeframe === "30d" || rawTimeframe === "1y" || rawTimeframe === "all"
    ? rawTimeframe : "24h";
  const section = url.searchParams.get("section") ?? "all";
  // An absent section means all; literal section=all is not supported by the
  // route and must not be confused with that default.
  if (url.searchParams.has("section") && !["summary", "charts", "traders"].includes(section)) return null;
  const quote = url.searchParams.get("quote_asset") || "XCP";
  if (quote !== "XCP" && quote !== "BTC") return null;
  const hidden = url.searchParams.get("include_hidden") === "1" ? "1" : "0";
  return `v2/${timeframe}/${hidden}/${section}/${section === "charts" ? "-" : quote}`;
}

/** Key for a collection's figures. `tagId` must come from the tags table, which
 * is what bounds how many of these there can be. */
export function taggedAnalyticsCacheKey(request: Request, tagId: number): string | null {
  const url = new URL(request.url);
  url.searchParams.delete("tag");
  const key = analyticsCacheKey(new Request(url));
  return key && `${key}/tag-${tagId}`;
}

/** Shared cache at the route's existing one-hour freshness bound. A hit's
 * edge TTL is its remaining lifetime, never a fresh extra hour. Cold requests
 * can duplicate work, but request-scoped promises and Responses are never
 * shared through module state across Worker requests. */
export async function cachedAnalytics(
  request: Request,
  db: D1Database,
  producer: () => Promise<Response>,
  now: () => number = () => Math.floor(Date.now() / 1000),
  key: string | null = analyticsCacheKey(request),
): Promise<Response> {
  if (key === null) return producer();
  const hit = await readD1Cache(db, key, now);
  if (hit) {
    return new Response(hit.body, { headers: {
      "content-type": "application/json",
      "cache-control": `public, max-age=${Math.min(TTL_SECONDS, hit.remaining)}`,
      "x-analytics-cache": "HIT",
    } });
  }
  const startedAt = now();
  const response = await producer();
  if (!response.ok) return response;
  // Never persist or edge-pin degraded responses that opted out of caching
  // (e.g., when upstream all-time Counterparty totals failed).
  const producerControl = response.headers.get("cache-control");
  if (producerControl && /\bno-store\b/i.test(producerControl)) {
    const uncached = new Response(response.body, response);
    uncached.headers.set("x-analytics-cache", "BYPASS");
    return uncached;
  }
  const body = await response.clone().text();
  // Preserve response availability if D1 cache writes fail or a future
  // response becomes too large for a practical D1 row.
  await writeD1Cache(db, key, body, startedAt + TTL_SECONDS, MAX_D1_CACHE_BODY_BYTES);
  const result = new Response(response.body, response);
  result.headers.set("cache-control", `public, max-age=${Math.max(0, startedAt + TTL_SECONDS - now())}`);
  result.headers.set("x-analytics-cache", "MISS");
  return result;
}
