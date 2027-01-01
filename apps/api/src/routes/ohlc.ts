import { INTERVAL_SECONDS, calendarBucket, nextBucket, walkBack } from "../lib/constants";
import { cacheControl } from "../utils/cache";
import { parseLimit } from "../utils/params";

export const VALID_INTERVALS = new Set(Object.keys(INTERVAL_SECONDS));
const MAX_OHLC_LIMIT = 500;
const MAX_GRID_BUCKETS = 1000;

function parseUnixParam(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw.trim())) return null;
  const parsed = Number(raw.trim());
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  n: number;
}

/**
 * The window a request is asking for, in bucket timestamps.
 *
 * Shared with the dispense series so both answer `from`/`to`/`limit` the
 * same way — a chart switching between the two shouldn't find that the
 * same query string means two different spans.
 */
export function resolveWindow(
  url: URL,
  interval: string,
  limit: number
): { windowStart: number; windowEnd: number } {
  const fromTs = parseUnixParam(url.searchParams.get("from"));
  const toTs = parseUnixParam(url.searchParams.get("to"));
  const safeLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 300, MAX_OHLC_LIMIT));
  const nowBucket = calendarBucket(Math.floor(Date.now() / 1000), interval);

  if (fromTs !== null && toTs !== null) {
    const windowEnd = calendarBucket(toTs, interval);
    // Clamp start so we don't exceed `limit` buckets
    const requestedStart = calendarBucket(fromTs, interval);
    const maxStart = walkBack(windowEnd, interval, safeLimit - 1);
    return { windowStart: requestedStart < maxStart ? maxStart : requestedStart, windowEnd };
  }
  if (fromTs !== null) {
    // Enforce `limit` even when `from` is provided without `to` so a request
    // like `interval=1h&from=0` cannot allocate hundreds of thousands of buckets.
    const requestedStart = calendarBucket(fromTs, interval);
    const maxStart = walkBack(nowBucket, interval, safeLimit - 1);
    return { windowStart: requestedStart < maxStart ? maxStart : requestedStart, windowEnd: nowBucket };
  }
  if (toTs !== null) {
    const windowEnd = calendarBucket(toTs, interval);
    return { windowStart: walkBack(windowEnd, interval, safeLimit - 1), windowEnd };
  }
  // Default: last `limit` buckets up to now
  return { windowStart: walkBack(nowBucket, interval, safeLimit - 1), windowEnd: nowBucket };
}

/**
 * Build a dense grid of candles for a fixed time window.
 *
 * Real candles are placed at their bucket timestamp; every other bucket
 * carries forward the previous close with volume 0.  Output size is
 * always exactly (windowEnd − windowStart) / step + 1 — bounded by
 * the time window, never by the sparsity of real data.
 *
 * If there's no seed price and no real candles have appeared yet in the
 * window, those leading buckets are skipped (no price to carry forward).
 */
export function buildGrid(
  realCandles: Candle[],
  seedClose: number | null,
  windowStart: number,
  windowEnd: number,
  interval: string
): Candle[] {
  if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowStart > windowEnd) {
    return [];
  }

  const byTime = new Map<number, Candle>();
  for (const c of realCandles) {
    byTime.set(c.t, c);
  }

  const grid: Candle[] = [];
  let lastClose = seedClose;
  let buckets = 0;

  for (
    let ts = windowStart;
    ts <= windowEnd && buckets < MAX_GRID_BUCKETS;
    ts = nextBucket(ts, interval), buckets++
  ) {
    const real = byTime.get(ts);
    if (real && real.n > 0) {
      grid.push(real);
      lastClose = real.c;
    } else if (lastClose !== null) {
      grid.push({
        t: ts,
        o: lastClose,
        h: lastClose,
        l: lastClose,
        c: lastClose,
        // Sales without a price of their own still count as volume.
        v: real?.v ?? 0,
        n: 0,
      });
    }
    // No seed and no real candle seen yet — skip this bucket
  }

  return grid;
}

export async function handleOhlc(
  request: Request,
  db: D1Database,
  pair: string
): Promise<Response> {
  const url = new URL(request.url);
  const interval = url.searchParams.get("interval");
  if (!interval || !VALID_INTERVALS.has(interval)) {
    return Response.json(
      { error: "interval required: 1h, 4h, 1d, 1w, 1m, 1y" },
      { status: 400 }
    );
  }

  const limit = parseLimit(url.searchParams.get("limit"), 300, MAX_OHLC_LIMIT);
  const { windowStart, windowEnd } = resolveWindow(url, interval, limit);

  // Two parallel queries:
  // 1. Real candles within the window
  // 2. Seed price (last close before the window, for carry-forward)
  const [realResult, seedResult] = await Promise.all([
    db
      .prepare(
        `SELECT timestamp, open, high, low, close, volume, trades
         FROM candles
         WHERE pair = ? AND interval = ? AND timestamp >= ? AND timestamp <= ?
         ORDER BY timestamp ASC`
      )
      .bind(pair, interval, windowStart, windowEnd)
      .all<{
        timestamp: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
        trades: number;
      }>(),
    db
      .prepare(
        `SELECT close FROM candles
         WHERE pair = ? AND interval = ? AND timestamp < ?
         ORDER BY timestamp DESC LIMIT 1`
      )
      .bind(pair, interval, windowStart)
      .first<{ close: number }>(),
  ]);

  const realCandles: Candle[] = realResult.results.map((c) => ({
    t: c.timestamp,
    o: c.open,
    h: c.high,
    l: c.low,
    c: c.close,
    v: c.volume,
    n: c.trades,
  }));

  const seedClose = seedResult?.close ?? null;
  const candles = buildGrid(realCandles, seedClose, windowStart, windowEnd, interval);

  return Response.json(
    { pair, interval, candles },
    {
      headers: {
        "Cache-Control": cacheControl(url, 60),
      },
    }
  );
}
