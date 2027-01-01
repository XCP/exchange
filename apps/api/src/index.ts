/**
 * xcpdex API Worker - Hono on Cloudflare Workers.
 * Routes: market data, portfolio, swaps, indexer cron.
 */

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bearerAuth } from 'hono/bearer-auth';

import { LOCK_TIMEOUT_SECONDS } from "./lib/constants";
import { isBlockedScraper } from "./lib/crawlers";
import { pruneExpiredD1Cache } from "./lib/d1-cache";
import { fixScientificNotationStream } from "./lib/json";
import { logError, logInfo } from "./lib/log";
import { CounterpartyProtocolError } from "./lib/protocol-status";
import { canonicalEdgeCacheUrl, isCacheableControl } from "./utils/cache";
import { parseLimit, parseOffset } from "./utils/params";
import { handleOhlc } from "./routes/ohlc";
import { handleDispenseOhlc } from "./routes/dispense-ohlc";
import { handleCombinedOhlc } from "./routes/combined-ohlc";
import { handlePoolLiquidity } from "./routes/pool-liquidity";
import { handleTrades } from "./routes/trades";
import { handlePair, handlePairs } from "./routes/pairs";
import { handleTrending } from "./routes/trending";
import { handleBook } from "./routes/book";
import { handleMarkets } from "./routes/markets";
import { handleAsset } from "./routes/asset";
import { handleAssets } from "./routes/assets";
import { handleAssetActivity } from "./routes/asset-activity";
import { handleAssetTrades } from "./routes/asset-trades";
import { handleAssetRankings } from "./routes/asset-rankings";
import { handlePortfolioBids, handlePortfolioValues, handlePortfolioDispensers, handlePortfolioOrders } from "./routes/portfolio";
import { handleDispenserStats, handleDispenserStatsList } from "./routes/dispenser-stats";
import { handleTradeSummary } from "./routes/trade-summary";
import { handleAnalytics } from "./routes/analytics";
import { handleOrdersLatest } from "./routes/orders-latest";
import { handleTradesLatest } from "./routes/trades-latest";
import { handleSearch } from "./routes/search";
import { handleBlock } from "./routes/block";
import { handleStatus } from "./routes/status";
import { handleTags, handleAssetTags } from "./routes/tags";
import { handleDeals } from "./routes/deals";
import { handleMempool } from "./routes/mempool";
import { handleAddressPools, handleAssetPoolVenue, handlePool, handlePoolAddress, handlePools } from "./routes/pools";
import { handleCgPairs, handleCgTickers, handleCgOrderbook, handleCgHistoricalTrades } from "./routes/coingecko";
import {
  handleCmcAssets,
  handleCmcOrderbook,
  handleCmcSummary,
  handleCmcTicker,
  handleCmcTrades,
} from "./routes/coinmarketcap";
import { handleCatalogPairs } from "./routes/catalog";
import { handleDefiLlamaVolume } from "./routes/defillama";
import openapi from "./openapi.json";
import { refreshDealScores } from "./indexer/deal-scores";
import { indexAllAssets, syncNewAssets } from "./indexer/assets";
import { handleDispensersLatest, handleDispensesLatest } from "./routes/dispensers-latest";
import { syncTags, syncTokenscanCollections, syncPepeWtfCollections, syncStampchainCollection, syncScannableNfts, syncKaleidoscope } from "./indexer/tags";
import { syncLowQualityAssets } from "./indexer/low-quality";
import { handleGetSwaps, handleGetSwap, retiredSwapRoutes } from "./routes/swaps";
import { syncBlocks } from "./indexer/sync-block";
import { syncPools } from "./indexer/pool-snapshot";
import { withLease, WRITER_LOCK_KEY } from "./indexer/lock";
import { clearUndoState, resetUndoBaselineFromCheckpoint } from "./indexer/reorg-undo";
import { runCatchupAggregation, runCatchupStats, runCatchupDispenserStats, aggregateCandlesForPair } from "./indexer/aggregate";
import { backfillTrades, backfillDispenses, backfillDispensers, backfillPoolTradesFromIndexedMatches, continueTradeRepair, repairOrderTrades } from "./indexer/backfill";
import { ensureStartCheckpoint, syncOrders, syncDispensers, runSnapshotStep, reindexOrders } from "./indexer/snapshot";
import { getMode, setMode, deleteState } from "./indexer/state";
import { updatePairStats, refreshStalePairStats, refreshLongWindowPairStats, backfillMissingLongnames } from "./indexer/stats";
import { refreshStaleDispenserStats, refreshLongWindowDispenserStats } from "./indexer/dispenser-stats";

/** Secrets are not present in wrangler.toml by design; all configured service,
 * storage, and variable bindings come from generated Cloudflare.Env types. */
export type Env = Cloudflare.Env & {
  INDEXER_TOKEN?: string;
  FEE_ADDRESS?: string;
};

type Bindings = Env;

const app = new Hono<{ Bindings: Bindings }>();

// Middleware

app.use('*', cors());

app.use('*', async (c, next) => {
  if (isBlockedScraper(c.req.header('user-agent'))) {
    return c.text('Forbidden', 403, { 'Cache-Control': 'public, max-age=86400' });
  }
  await next();
});

app.onError((error, c) => {
  if (error instanceof CounterpartyProtocolError) {
    logError('COUNTERPARTY_PROTOCOL_BLOCKED', {
      path: new URL(c.req.url).pathname,
      protocol_status: error.protocolStatus,
      required_version: error.requiredVersion,
      error,
    });
    return c.json(
      {
        error: error.message,
        protocol_status: error.protocolStatus,
        required_version: error.requiredVersion,
      },
      503,
      { 'Cache-Control': 'no-store' }
    );
  }
  if (error instanceof Error && /D1 DB is overloaded/i.test(error.message)) {
    logError('D1_OVERLOADED', { path: new URL(c.req.url).pathname, error });
    return c.json(
      { error: 'Database temporarily busy; please retry shortly' },
      503,
      { 'Cache-Control': 'no-store', 'Retry-After': '2' }
    );
  }
  logError('UNHANDLED_REQUEST_ERROR', { path: new URL(c.req.url).pathname, error });
  return c.json({ error: 'Internal server error' }, 500, { 'Cache-Control': 'no-store' });
});

/**
 * Let the browser report timing for our own responses.
 *
 * Resource Timing zeroes `requestStart`/`responseStart` for cross-origin
 * responses unless the server opts in, and the site is served from xcpdex.com
 * while the API answers from api.xcpdex.com — so every measurement taken in a
 * real browser collapsed to a single opaque `duration`. A 1,150ms homepage
 * call could not be split into "queued behind the JS download" and "the worker
 * was slow", which are opposite problems with opposite fixes.
 *
 * Only timing is exposed, never headers or bodies, and every route here is
 * public and unauthenticated. Registered ahead of the cache middleware so it
 * also lands on responses served straight from the colo cache, which return
 * early and never reach the handler.
 */
app.use('*', async (c, next) => {
  await next();
  c.res.headers.set('Timing-Allow-Origin', '*');
});

/**
 * Serve GETs from the colo's cache before the handler runs.
 *
 * Every read route already sets `cache-control`, and that header was doing
 * half the job it looked like it was doing: a Worker on a custom domain runs
 * BEFORE the zone cache, so `public, max-age=60` was a browser-only
 * instruction. Responses carried no cf-cache-status header at all, because
 * they never entered Cloudflare's cache — every distinct visitor's first
 * call, and every call after their own browser cache lapsed, ran the handler
 * and queried D1.
 *
 * That is invisible at low traffic and exactly the wrong shape for a launch:
 * the browse pages poll per open tab, so a thousand tabs is a thousand
 * independent invocations asking one database the same question. With this
 * they collapse to roughly one origin request per colo per TTL.
 *
 * Per-colo rather than global — N warm caches, warmed in proportion to how
 * many places the traffic comes from rather than how much of it there is.
 */
app.use('*', async (c, next) => {
  // Nothing that mutates, and nothing the Cache API will not key on. The
  // /swaps and /indexer routes are POSTs and skip this entirely.
  if (c.req.method !== 'GET') return next();

  // A websocket upgrade is a GET, but it is a handshake, not a document. There
  // is no body to store and the 101 must reach the client untouched, so it
  // never enters the cache path at all.
  if (c.req.header('Upgrade') === 'websocket') return next();

  const cache = caches.default;
  const cacheKey = new Request(canonicalEdgeCacheUrl(c.req.url), { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  await next();

  // Errors are never cached. A 400 from a bad param and a 500 from a
  // transient D1 blip would both otherwise stick for the TTL, turning one bad
  // moment into a minute of them.
  const res = c.res;
  if (!res.ok) return;

  // Store only what explicitly asked for shared caching with a positive TTL —
  // skip missing headers, `no-store`, `private`, and `max-age=0`.
  if (!isCacheableControl(res.headers.get('Cache-Control'))) return;

  // clone() because a body reads once and the caller still needs it;
  // waitUntil so filling the cache never delays the response that filled it.
  c.executionCtx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => undefined));
});

// Fix scientific notation in JSON responses (e.g. 7.1e-7 -> 0.00000071)
// while preserving streaming and bounded memory use.
app.use('*', async (c, next) => {
  await next();
  const ct = c.res.headers.get('Content-Type') || '';
  if (ct.includes('application/json') && c.res.body) {
    const headers = new Headers(c.res.headers);
    headers.delete('content-length');
    c.res = new Response(fixScientificNotationStream(c.res.body), {
      status: c.res.status,
      statusText: c.res.statusText,
      headers,
    });
  }
});

// Auth for indexer endpoints
app.use('/indexer/*', async (c, next) => {
  if (c.req.method !== 'POST') return next();
  if (!c.env.INDEXER_TOKEN) {
    return Response.json({ error: 'INDEXER_TOKEN not configured' }, { status: 500 });
  }
  const auth = bearerAuth<{ Bindings: Bindings }>({ token: c.env.INDEXER_TOKEN });
  return auth(c, next);
});

// Public Routes

// `?venue=all` merges the BTC-quoted order book with dispenser sales — see
// combined-ohlc.ts for why that is only defined when the quote asset is BTC.
app.get('/ohlc/:pair', (c) =>
  new URL(c.req.raw.url).searchParams.get('venue') === 'all'
    ? handleCombinedOhlc(c.req.raw, c.env.DB, c.req.param('pair'))
    : handleOhlc(c.req.raw, c.env.DB, c.req.param('pair')));
// Every fill on the book and in pools, across all markets — see trades-latest.ts. Before the route below, which would read "latest" as a pair.
app.get('/trades/latest', (c) => handleTradesLatest(c.req.raw, c.env.DB));
app.get('/trades/:pair', (c) => handleTrades(c.req.raw, c.env.DB, c.req.param('pair')));
app.get('/book/:pair', (c) => handleBook(c.req.raw, c.env.DB, c.req.param('pair')));
app.get('/pair/:pair', (c) => handlePair(new URL(c.req.url), c.env.DB, c.req.param('pair')));
app.get('/pairs', (c) => handlePairs(c.req.raw, c.env.DB));
app.get('/trade-summary', (c) => handleTradeSummary(c.req.raw, c.env.DB));
app.get('/markets', (c) => handleMarkets(c.req.raw, c.env.DB));
app.get('/assets', (c) => handleAssets(c.req.raw, c.env.DB));
app.get('/trending', (c) => handleTrending(c.req.raw, c.env.DB));
app.get('/asset/:name', (c) => handleAsset(new URL(c.req.url), c.env.DB, c.req.param('name')));
// Every fill of this asset across pairs and venues — see asset-trades.ts.
app.get('/asset/:name/trades', (c) => handleAssetTrades(c.req.raw, c.env.DB, c.req.param('name')));
app.get('/asset/:name/activity', (c) => handleAssetActivity(c.req.raw, c.env.DB, c.req.param('name')));
app.get('/asset/:name/rankings', (c) => handleAssetRankings(c.req.raw, c.env.DB, c.req.param('name')));
app.get('/portfolio/:address/bids', (c) => handlePortfolioBids(c.req.raw, c.env.DB, c.env.CP_API_BASE, c.req.param('address')));
app.get('/portfolio/:address/values', (c) => handlePortfolioValues(c.req.raw, c.env.DB, c.env.CP_API_BASE, c.req.param('address')));
app.get('/portfolio/:address/orders', (c) => handlePortfolioOrders(c.req.raw, c.env.DB, c.req.param('address')));
app.get('/portfolio/:address/dispensers', (c) => handlePortfolioDispensers(c.req.raw, c.env.DB, c.req.param('address')));
app.get('/dispenser-stats', (c) => handleDispenserStatsList(c.req.raw, c.env.DB));
app.get('/dispenser-stats/:asset', (c) => handleDispenserStats(new URL(c.req.url), c.env.DB, c.req.param('asset')));
app.get('/orders/latest', (c) => handleOrdersLatest(c.req.raw, c.env.DB));
app.get('/dispensers/latest', (c) => handleDispensersLatest(c.req.raw, c.env.DB));
app.get('/dispenses/latest', (c) => handleDispensesLatest(c.req.raw, c.env.DB));
// Same response shape as /ohlc/:pair, but priced in BTC — see dispense-ohlc.ts.
app.get('/dispenses/ohlc/:asset', (c) => handleDispenseOhlc(c.req.raw, c.env.DB, c.req.param('asset')));
app.get('/search', (c) => handleSearch(c.req.raw, c.env.DB));
app.get('/analytics', (c) => handleAnalytics(c.req.raw, c.env.DB, c.env.CP_API_BASE));
app.get('/block', (c) => handleBlock(c.env.DB));
app.get('/tags', (c) => handleTags(c.req.raw, c.env.DB));
app.get('/tags/asset/:asset', (c) => handleAssetTags(c.req.raw, c.env.DB, c.req.param('asset')));
app.get('/deals', (c) => handleDeals(c.req.raw, c.env.DB));
// Site-wide "how many people have xcpdex.com open right now" — one fixed room,
// every page connects to the same instance. Registered before the cache
// middleware's concerns because a websocket upgrade is not a cacheable GET.
app.get('/ws/presence', (c) => {
  if (c.req.header('Upgrade') !== 'websocket') {
    return c.text('expected a websocket upgrade', 426);
  }
  const id = c.env.SITE_PRESENCE.idFromName('global');
  return c.env.SITE_PRESENCE.get(id).fetch(c.req.raw);
});

// The unconfirmed side of the DEX, folded to one row per transaction and
// served from our edge so a thousand tabs are not a thousand calls to a public
// Counterparty node. See routes/mempool.ts.
app.get('/mempool', (c) => handleMempool(c.req.raw, c.env));

app.get('/pools', (c) => handlePools(c.req.raw, c.env.DB));
app.get('/pools/:lpAsset', (c) => handlePool(new URL(c.req.url), c.env.DB, c.req.param('lpAsset')));
// Reserves over time, straight from pool_updates — see pool-liquidity.ts.
app.get('/pools/:lpAsset/liquidity', (c) => handlePoolLiquidity(c.req.raw, c.env.DB, c.req.param('lpAsset')));
app.get('/pools/:lpAsset/addresses/:address', (c) => handlePoolAddress(new URL(c.req.url), c.env.DB, c.req.param('lpAsset'), c.req.param('address')));
app.get('/addresses/:address/pools', (c) => handleAddressPools(new URL(c.req.url), c.env.DB, c.req.param('address')));
// "Can this asset be swapped, and against what?" — decides whether the swap tab
// is offered at all. Deliberately not /pools?asset=, which computes fee and
// volume projections this question does not need.
app.get('/assets/:asset/pool-venue', (c) => handleAssetPoolVenue(new URL(c.req.url), c.env.DB, c.req.param('asset')));

// Aggregator Integration Routes (CoinGecko / CoinMarketCap ideal API specs)

app.get('/coingecko/pairs', (c) => handleCgPairs(c.req.raw, c.env.DB));
app.get('/coingecko/tickers', (c) => handleCgTickers(c.req.raw, c.env.DB));
app.get('/coingecko/orderbook', (c) => handleCgOrderbook(c.req.raw, c.env.DB));
app.get('/coingecko/historical_trades', (c) => handleCgHistoricalTrades(c.req.raw, c.env.DB));
app.get('/coinmarketcap/summary', (c) => handleCmcSummary(c.req.raw, c.env.DB));
app.get('/coinmarketcap/assets', (c) => handleCmcAssets(c.req.raw, c.env.DB));
app.get('/coinmarketcap/ticker', (c) => handleCmcTicker(c.req.raw, c.env.DB));
app.get('/coinmarketcap/orderbook/:marketPair', (c) =>
  handleCmcOrderbook(c.req.raw, c.env.DB, c.req.param('marketPair')));
app.get('/coinmarketcap/trades/:marketPair', (c) =>
  handleCmcTrades(c.req.raw, c.env.DB, c.req.param('marketPair')));
app.get('/defillama/volume', (c) => handleDefiLlamaVolume(c.req.raw, c.env.DB));
app.get('/catalog/pairs', (c) => handleCatalogPairs(c.req.raw, c.env.DB));
app.get('/openapi.json', () =>
  Response.json(openapi, { headers: { 'Cache-Control': 'public, max-age=3600' } }));

// Swap Routes

app.get('/swaps', (c) => handleGetSwaps(c.req.raw, c.env.DB));
app.get('/swaps/:id', (c) => handleGetSwap(c.env.DB, c.req.param('id')));
app.route('/swaps', retiredSwapRoutes);

// Status

app.get('/status', (c) => handleStatus(c.env.DB));

// Indexer Routes (auth handled by middleware)

const TRANSIENT_INDEXER_STATE_KEYS = [
  "trade_backfill_cursor",
  "trade_backfill_total",
  "dispense_backfill_cursor",
  "dispense_backfill_total",
  "dispenser_backfill_cursor",
  "dispenser_backfill_total",
  "pool_snapshot_cursor",
  "aggregation_cursor",
  "snapshot_phase",
  "snapshot_dispenser_cursor_0",
  "snapshot_dispenser_cursor_1",
  "stats_cursor",
  "dispenser_stats_cursor",
  "rollback_plan",
  "pending_block",
  "pending_postprocess",
  "cron_lock",
];

async function runWithWriterLock(
  db: D1Database,
  fn: () => Promise<Response>
): Promise<Response> {
  const res = await withLease(db, fn, { key: WRITER_LOCK_KEY, ttlSeconds: LOCK_TIMEOUT_SECONDS });
  if (!res.acquired) {
    return Response.json(
      { error: "Indexer writer lock is currently held; retry shortly" },
      { status: 409 }
    );
  }
  return res.value;
}

app.post('/indexer/refresh-deals', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const result = await refreshDealScores(c.env.DB);
    return Response.json({ ok: true, ...result });
  })
);

app.post('/indexer/sync-assets', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const url = new URL(c.req.url);
    const mode = url.searchParams.get("mode") ?? "incremental";
    const maxPages = parseLimit(url.searchParams.get("pages"), mode === "full" ? 20 : 10, 500);
    const reset = url.searchParams.get("reset") === "1";
    const result = mode === "full"
      ? await indexAllAssets(c.env.DB, maxPages, reset, c.env.CP_API_BASE)
      : await syncNewAssets(c.env.DB, maxPages, c.env.CP_API_BASE);
    return Response.json({ ok: true, mode, ...result });
  })
);

app.post('/indexer/start', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const mode = await getMode(c.env.DB);
    if (mode !== "IDLE") {
      return Response.json({ error: `Cannot start: mode is ${mode}, expected IDLE` }, { status: 409 });
    }
    await ensureStartCheckpoint(c.env.DB, c.env.CP_API_BASE);
    await Promise.all(TRANSIENT_INDEXER_STATE_KEYS.map((k) => deleteState(c.env.DB, k)));
    await clearUndoState(c.env.DB);
    await setMode(c.env.DB, "BACKFILL_TRADES");
    return Response.json({ ok: true, mode: "BACKFILL_TRADES" });
  })
);

app.post('/indexer/backfill', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const url = new URL(c.req.url);
    const pages = parseLimit(url.searchParams.get("pages"), 20, 50);
    const mode = await getMode(c.env.DB);

    switch (mode) {
      case "BACKFILL_TRADES": return Response.json(await backfillTrades(c.env.DB, c.env.CP_API_BASE, pages));
      case "BACKFILL_DISPENSES": return Response.json(await backfillDispenses(c.env.DB, c.env.CP_API_BASE, pages));
      case "BACKFILL_DISPENSERS": return Response.json(await backfillDispensers(c.env.DB, c.env.CP_API_BASE, pages));
      case "SNAPSHOT_SYNC": return Response.json({ type: "snapshot", ...await runSnapshotStep(c.env.DB, c.env.CP_API_BASE) });
      case "BUILD_AGGREGATES": return Response.json({ type: "aggregates", ...await runCatchupAggregation(c.env.DB) });
      case "REFRESH_STATS": {
        const statResult = await runCatchupStats(c.env.DB);
        const dispResult = await runCatchupDispenserStats(c.env.DB);
        const done = statResult.done && dispResult.done;
        if (done) await setMode(c.env.DB, "FOLLOWING");
        return Response.json({ type: "refresh_stats", pairs: statResult, dispensers: dispResult, done });
      }
      case "FOLLOWING": return Response.json({ done: true, mode: "FOLLOWING" });
      default: return Response.json({ error: `Cannot backfill in mode: ${mode}` }, { status: 409 });
    }
  })
);

app.post('/indexer/aggregate', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const url = new URL(c.req.url);
    if (!url.searchParams.has("offset")) {
      await c.env.DB.prepare(
        `INSERT INTO indexer_state (key, value) VALUES ('aggregation_cursor', '') ON CONFLICT (key) DO NOTHING`
      ).run();
      return Response.json(await runCatchupAggregation(c.env.DB));
    }

    const offset = parseOffset(url.searchParams.get("offset"));
    const limit = parseLimit(url.searchParams.get("limit"), 100, 200);
    const pairs = await c.env.DB.prepare(
      `SELECT pair, base_asset, quote_asset, first_trade_time FROM pair_stats ORDER BY pair LIMIT ? OFFSET ?`
    ).bind(limit, offset).all<{ pair: string; base_asset: string; quote_asset: string; first_trade_time: number | null }>();

    for (const p of pairs.results) {
      await aggregateCandlesForPair(c.env.DB, p.pair, p.first_trade_time ?? 0);
      await updatePairStats(c.env.DB, p.pair, p.base_asset, p.quote_asset);
    }

    return Response.json({ aggregated: pairs.results.length, offset, pairs: pairs.results.map((p) => p.pair) });
  })
);

app.post('/indexer/sync', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const maxBlocks = parseLimit(new URL(c.req.url).searchParams.get("blocks"), 10, 50);
    return Response.json(await syncBlocks(c.env.DB, c.env.CP_API_BASE, maxBlocks, { lockHeld: true }));
  })
);

app.post('/indexer/sync-pools', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const url = new URL(c.req.url);
    const maxPages = parseLimit(url.searchParams.get("pages"), 10, 50);
    const cursor = url.searchParams.get("cursor");
    const result = await syncPools(c.env.DB, c.env.CP_API_BASE, maxPages, cursor);
    await resetUndoBaselineFromCheckpoint(c.env.DB);
    return Response.json(result);
  })
);

app.post('/indexer/backfill-pool-trades', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const limit = parseLimit(new URL(c.req.url).searchParams.get("limit"), 500, 2000);
    const result = await backfillPoolTradesFromIndexedMatches(c.env.DB, limit);

    if (result.affected_pairs.length > 0) {
      const pairs = await c.env.DB
        .prepare(
          `SELECT pair, base_asset, quote_asset, MIN(block_time) AS first_time
           FROM trades
           WHERE pair IN (SELECT value FROM json_each(?))
           GROUP BY pair, base_asset, quote_asset`
        )
        .bind(JSON.stringify(result.affected_pairs))
        .all<{ pair: string; base_asset: string; quote_asset: string; first_time: number }>();

      for (const p of pairs.results) {
        await aggregateCandlesForPair(c.env.DB, p.pair, p.first_time ?? 0);
        await updatePairStats(c.env.DB, p.pair, p.base_asset, p.quote_asset);
      }
    }

    return Response.json(result);
  })
);

// Add completed order matches that were never recorded and correct prices and
// volumes stored from rounded values, newest first; see repairOrderTrades.
app.post('/indexer/repair-trades', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const url = new URL(c.req.url);
    const pages = parseLimit(url.searchParams.get("pages"), 10, 50);
    return Response.json(
      await repairOrderTrades(c.env.DB, c.env.CP_API_BASE, pages, url.searchParams.get("cursor") || null)
    );
  })
);

app.post('/indexer/full-sync', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const [orderResult, dispenserResult, poolResult] = await Promise.allSettled([
      syncOrders(c.env.DB, c.env.CP_API_BASE),
      syncDispensers(c.env.DB, c.env.CP_API_BASE),
      syncPools(c.env.DB, c.env.CP_API_BASE),
    ]);
    await resetUndoBaselineFromCheckpoint(c.env.DB);
    return Response.json({
      orders: orderResult.status === "fulfilled" ? orderResult.value : { error: String(orderResult.reason) },
      dispensers: dispenserResult.status === "fulfilled" ? dispenserResult.value : { error: String(dispenserResult.reason) },
      pools: poolResult.status === "fulfilled" ? poolResult.value : { error: String(poolResult.reason) },
    });
  })
);

app.post('/indexer/reindex-orders', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const url = new URL(c.req.url);
    const status = url.searchParams.get("status") ?? "open";
    const cursor = url.searchParams.get("cursor") || null;
    const batch = parseLimit(url.searchParams.get("batch"), 200, 1000);
    const result = await reindexOrders(c.env.DB, c.env.CP_API_BASE, status, cursor, batch);
    await resetUndoBaselineFromCheckpoint(c.env.DB);
    return Response.json(result);
  })
);

app.post('/indexer/reset', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    await Promise.all([
      setMode(c.env.DB, "IDLE"),
      ...TRANSIENT_INDEXER_STATE_KEYS.map((k) => deleteState(c.env.DB, k)),
    ]);
    await clearUndoState(c.env.DB);
    return Response.json({ ok: true, mode: "IDLE" });
  })
);

app.post('/indexer/backfill-missing', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    await Promise.all([
      deleteState(c.env.DB, "dispense_backfill_cursor"),
      deleteState(c.env.DB, "dispense_backfill_total"),
      deleteState(c.env.DB, "dispenser_backfill_cursor"),
      deleteState(c.env.DB, "dispenser_backfill_total"),
    ]);
    await setMode(c.env.DB, "BACKFILL_DISPENSES");
    return Response.json({ ok: true, mode: "BACKFILL_DISPENSES" });
  })
);

app.post('/indexer/sync-tags', (c) =>
  runWithWriterLock(c.env.DB, async () => {
    const tagType = new URL(c.req.url).searchParams.get("type") ?? "collection";
    const syncFns: Record<string, () => Promise<any>> = {
      tokenscan: () => syncTokenscanCollections(c.env.DB),
      pepewtf: () => syncPepeWtfCollections(c.env.DB),
      stampchain: () => syncStampchainCollection(c.env.DB),
      scannable: () => syncScannableNfts(c.env.DB),
      kaleidoscope: () => syncKaleidoscope(c.env.DB),
    };
    const fn = syncFns[tagType] ?? (() => syncTags(c.env.DB, tagType));
    return Response.json({ ok: true, ...await fn() });
  })
);

// Pull xcp.io's low-quality asset list and re-apply the hidden flags. Cron runs it daily; this is
// the manual trigger for when a market gets flagged upstream and should drop off our lists now.
app.post('/indexer/sync-low-quality', (c) =>
  runWithWriterLock(c.env.DB, async () =>
    Response.json({ ok: true, ...await syncLowQualityAssets(c.env.DB) })
  )
);

// Cron

// The scheduled handler is separate from Hono (Workers API requirement)
async function scheduled(env: Env): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await withLease(
    env.DB,
    async () => {
      const mode = await getMode(env.DB);

      switch (mode) {
        case "IDLE": break;
        case "BACKFILL_TRADES": {
          const r = await backfillTrades(env.DB, env.CP_API_BASE, 20);
          logInfo("CRON_BACKFILL_TRADES", { inserted: r.inserted, progress: r.progress });
          break;
        }
        case "BACKFILL_DISPENSES": {
          const r = await backfillDispenses(env.DB, env.CP_API_BASE, 20);
          logInfo("CRON_BACKFILL_DISPENSES", { inserted: r.inserted, progress: r.progress });
          break;
        }
        case "BACKFILL_DISPENSERS": {
          const r = await backfillDispensers(env.DB, env.CP_API_BASE, 20);
          logInfo("CRON_BACKFILL_DISPENSERS", { inserted: r.inserted, progress: r.progress });
          break;
        }
        case "SNAPSHOT_SYNC": {
          const r = await runSnapshotStep(env.DB, env.CP_API_BASE);
          logInfo("CRON_SNAPSHOT_SYNC", { step: r.step, done: r.done });
          break;
        }
        case "BUILD_AGGREGATES": {
          const r = await runCatchupAggregation(env.DB);
          logInfo("CRON_AGGREGATION", { done: r.done });
          break;
        }
        case "REFRESH_STATS": {
          const statResult = await runCatchupStats(env.DB);
          const dispResult = await runCatchupDispenserStats(env.DB);
          logInfo("CRON_STATS_REFRESH", {
            pairs: statResult.processed,
            dispensers: dispResult.processed,
          });
          if (statResult.done && dispResult.done) {
            await setMode(env.DB, "FOLLOWING");
          }
          break;
        }
        case "FOLLOWING": {
          let syncResult: { last_block: number };
          try {
            syncResult = await syncBlocks(env.DB, env.CP_API_BASE, 10, { lockHeld: true });
          } catch (error) {
            logError("CRON_SYNC_BLOCKS_FAILED", {
              error: error instanceof Error ? error.message : String(error),
              ...(error instanceof CounterpartyProtocolError
                ? {
                    protocol_status: error.protocolStatus,
                    required_version: error.requiredVersion,
                  }
                : {}),
            });
            break;
          }
          const stampGate = async (key: string) => {
            await env.DB.prepare(
              `INSERT INTO indexer_state (key, value) VALUES (?, ?)
               ON CONFLICT (key) DO UPDATE SET value = excluded.value`
            ).bind(key, String(now)).run();
          };
          const sweepGate = async (
            key: string,
            seconds: number,
            run: () => Promise<unknown>,
            alsoStampKeys: string[] = []
          ): Promise<boolean> => {
            const row = await env.DB.prepare(`SELECT value FROM indexer_state WHERE key = ?`)
              .bind(key).first<{ value: string }>();
            if (now - Number(row?.value ?? 0) < seconds) return false;
            await run();
            await stampGate(key);
            for (const extraKey of alsoStampKeys) await stampGate(extraKey);
            return true;
          };

          // Run daily 1y sweeps BEFORE hourly 30d sweeps: the 1y sweep is a strict
          // superset of the 30d window and stamps both gates on success, avoiding
          // duplicate recomputation of every 30d-active row on the daily tick.
          const pair1yRan = await sweepGate(
            "pair_stats_1y_swept_at",
            86400,
            () => refreshLongWindowPairStats(env.DB),
            ["pair_stats_swept_at"]
          ).catch((error) => {
            logError("PAIR_STATS_1Y_SWEEP_FAILED", { error });
            return false;
          });
          if (!pair1yRan) {
            await sweepGate("pair_stats_swept_at", 3600, () => refreshStalePairStats(env.DB))
              .catch((error) => logError("PAIR_STATS_SWEEP_FAILED", { error }));
          }

          const disp1yRan = await sweepGate(
            "dispenser_stats_1y_swept_at",
            86400,
            () => refreshLongWindowDispenserStats(env.DB),
            ["dispenser_stats_swept_at"]
          ).catch((error) => {
            logError("DISPENSER_STATS_1Y_SWEEP_FAILED", { error });
            return false;
          });
          if (!disp1yRan) {
            await sweepGate("dispenser_stats_swept_at", 3600, () => refreshStaleDispenserStats(env.DB))
              .catch((error) => logError("DISPENSER_STATS_SWEEP_FAILED", { error }));
          }

          // Reconcile pool reserves against Counterparty's own snapshot, recording
          // reorg_undo before-images at the current verified block checkpoint.
          const undoBlock = syncResult.last_block > 0 ? syncResult.last_block : undefined;
          await sweepGate("pool_snapshot_swept_at", 3600, () =>
            syncPools(env.DB, env.CP_API_BASE, 10, null, { undoBlock })
          ).catch((error) => logError("POOL_SNAPSHOT_SWEEP_FAILED", { error }));

          await sweepGate("deal_scores_refreshed_at", 86400, () => refreshDealScores(env.DB))
            .catch((error) => logError("DEAL_SCORES_SWEEP_FAILED", { error }));

          // Failure must NOT advance low_quality_synced_at so transient xcp.io
          // errors retry on the next tick instead of waiting 24 hours.
          await sweepGate("low_quality_synced_at", 86400, () => syncLowQualityAssets(env.DB))
            .catch((error) => logError("LOW_QUALITY_SYNC_FAILED", { error }));

          await sweepGate("analytics_cache_pruned_at", 3600, () => pruneExpiredD1Cache(env.DB))
            .catch((error) => logError("ANALYTICS_CACHE_PRUNE_FAILED", { error }));

          await continueTradeRepair(env.DB, env.CP_API_BASE)
            .then((r) => { if (r) logInfo("CRON_TRADE_REPAIR", r); })
            .catch((error) => logError("TRADE_REPAIR_FAILED", { error }));

          await syncNewAssets(env.DB, 2, env.CP_API_BASE)
            .catch((error) => logError("SYNC_NEW_ASSETS_FAILED", { error }));
          await backfillMissingLongnames(env.DB, 10, { apiBase: env.CP_API_BASE })
            .catch((error) => logError("BACKFILL_LONGNAMES_FAILED", { error }));
          break;
        }
      }
    },
    { key: WRITER_LOCK_KEY, ttlSeconds: LOCK_TIMEOUT_SECONDS, now }
  );
}

export { SitePresence } from "./durable/site-presence";

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(scheduled(env));
  },
} satisfies ExportedHandler<Bindings>;
