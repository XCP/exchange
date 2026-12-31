import { calendarBucket, nextBucket } from "../lib/constants";
import { cacheControl } from "../utils/cache";
import { parseLimit } from "../utils/params";
import { buildGrid, resolveWindow, VALID_INTERVALS, type Candle } from "./ohlc";

/**
 * OHLC for an asset's dispenser sales.
 *
 * The third venue. Order-book matches and pool swaps already share the
 * `trades` table and so already share one candle series (`/ohlc/:pair`), but
 * dispenses can't join them: a dispense is paid in BITCOIN, while a DEX pair
 * like PEPECASH/XCP is priced in XCP. Putting both on one axis would need a
 * BTC↔XCP rate we can't source from our own data — the XCP/BTC book has 2
 * real trade days in the last 365 — so this is a separate series in its own
 * denomination rather than a blend that would quietly invent a number.
 *
 * The response shape is identical to `/ohlc/:pair` on purpose, down to the
 * dense carry-forward grid, so the same chart component and hook render
 * either one without knowing which venue it is looking at.
 *
 * Computed on the fly rather than pre-aggregated into a table like
 * `candles`. Measured against production: 207,307 dispenses across 19,576
 * assets, and the heaviest single asset (ORDIPEPE) has 20,692 — then OXBT
 * 18,707, XCP 18,380, PEPECASH 5,306. One asset's whole history is a single
 * indexed scan on `idx_dispenses_asset_time (asset, block_time)` that
 * collapses to at most 500 candles before it is serialised, behind a 60s
 * cache. A rollup table plus indexer wiring buys nothing at that size.
 */

/**
 * Ceiling on the raw scan, with roughly 3x headroom over the biggest asset.
 *
 * Sized against the real table rather than a guess: an earlier figure of
 * 20,000 came from a public endpoint that silently returned only its first
 * page, and would have clipped the busiest asset by 692 rows.
 */
const MAX_ROWS = 60_000;

export interface DispenseRow {
  block_time: number;
  price: number;
  dispense_quantity: number;
  /** Assets bought by the same payment. Above one, `price` is only a share of it. */
  payment_asset_count?: number;
}

/**
 * Dispenses with a price of their own. When one payment sets off several
 * assets' dispensers, the split between them is our accounting, not a price
 * anyone paid, so it belongs in volume but never on a price chart.
 */
export const PRICED_DISPENSE = "d.execution_price > 0 AND d.payment_asset_count <= 1";

/**
 * Roll raw dispenses into candles.
 *
 * Bucketed in JS rather than SQL because two of the six intervals are
 * calendar-based — a month and a year aren't fixed multiples of seconds, so
 * `(block_time / step) * step` would silently drift. `calendarBucket` is the
 * same function the trade aggregator uses, which is what keeps the two
 * series' buckets aligned.
 *
 * Bundled dispenses add volume only: they set no price and do not count toward
 * `n`. A bucket with nothing else in it comes out as `n: 0` with its volume,
 * and `buildGrid` gives it the last known price.
 */
export function rollUp(rows: DispenseRow[], interval: string): Candle[] {
  const buckets = new Map<number, Candle>();

  for (const r of rows) {
    const t = calendarBucket(r.block_time, interval);
    const existing = buckets.get(t);
    if ((r.payment_asset_count ?? 1) > 1) {
      if (existing) existing.v += r.dispense_quantity;
      else buckets.set(t, { t, o: 0, h: 0, l: 0, c: 0, v: r.dispense_quantity, n: 0 });
      continue;
    }
    if (!existing || existing.n === 0) {
      buckets.set(t, {
        t,
        o: r.price,
        h: r.price,
        l: r.price,
        c: r.price,
        v: (existing?.v ?? 0) + r.dispense_quantity,
        n: 1,
      });
      continue;
    }
    // Rows arrive oldest-first, so the running last write IS the close.
    existing.c = r.price;
    if (r.price > existing.h) existing.h = r.price;
    if (r.price < existing.l) existing.l = r.price;
    existing.v += r.dispense_quantity;
    existing.n++;
  }

  return [...buckets.values()].sort((a, b) => a.t - b.t);
}

export async function handleDispenseOhlc(
  request: Request,
  db: D1Database,
  asset: string
): Promise<Response> {
  const url = new URL(request.url);
  const interval = url.searchParams.get("interval");
  if (!interval || !VALID_INTERVALS.has(interval)) {
    return Response.json(
      { error: "interval required: 1h, 4h, 1d, 1w, 1m, 1y" },
      { status: 400 }
    );
  }

  const limit = parseLimit(url.searchParams.get("limit"), 300, 500);
  const { windowStart, windowEnd } = resolveWindow(url, interval, limit);

  // Bundles are read for their volume; rollUp keeps them out of the prices.
  const [rowsResult, seedResult] = await Promise.all([
    db
      .prepare(
        `SELECT d.block_time, d.execution_price AS price, d.dispense_quantity, d.payment_asset_count
         FROM dispenses d
         WHERE d.asset = ? AND d.execution_price > 0
           AND d.block_time >= ? AND d.block_time < ?
         ORDER BY d.block_time DESC, d.id DESC
         LIMIT ?`
      )
      // `windowEnd` is the last bucket's START, so the scan has to reach the
      // start of the bucket after it or the newest sales fall outside it.
      //
      // Ordered NEWEST-first so that if MAX_ROWS ever does bite, it drops the
      // oldest history rather than the most recent sales. Truncating the
      // newest end would draw a chart that simply stops partway, which reads
      // as "this asset stopped trading" — a wrong answer rather than a short
      // one. Reversed below, since the roll-up needs oldest-first.
      .bind(asset, windowStart, nextBucket(windowEnd, interval), MAX_ROWS)
      .all<DispenseRow>(),
    db
      .prepare(
        `SELECT d.execution_price AS price
         FROM dispenses d
         WHERE d.asset = ? AND ${PRICED_DISPENSE} AND d.block_time < ?
         ORDER BY d.block_time DESC, d.id DESC LIMIT 1`
      )
      .bind(asset, windowStart)
      .first<{ price: number }>(),
  ]);

  // Back to oldest-first: the roll-up's running last-write IS the close.
  const ordered = [...rowsResult.results].reverse()

  const candles = buildGrid(
    rollUp(ordered, interval),
    seedResult?.price ?? null,
    windowStart,
    windowEnd,
    interval
  );

  return Response.json(
    { asset, interval, quote: "BTC", candles },
    {
      headers: {
        "Cache-Control": cacheControl(url, 60),
      },
    }
  );
}
