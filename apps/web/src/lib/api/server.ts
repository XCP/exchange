import 'server-only'
import { cache } from 'react'
import { getCloudflareContext } from '@opennextjs/cloudflare'

import type { PairStats } from '@/lib/hooks/usePairStats'
import type { DispenserStats } from '@/lib/hooks/useDispenserStats'
import { assetInfoUrl, holdersUrl } from '@/lib/api/counterparty'
import { floorOf, latestSale, type AssetState, type Traded } from '@/lib/metadata'
import { discard } from '@/lib/net'
import { poolOffers } from '@/lib/pool-offers'

/**
 * Deadline for server-side fetches.
 *
 * These run inside the Worker while rendering a page, so a third party that
 * stalls does not just delay a widget -- it holds the request open, burns wall
 * time against the invocation, and delays the HTML for everyone hitting that
 * route until the ISR entry is written. Every one of these already returns
 * null on failure; without a signal none of them ever reaches that branch when
 * the failure is a stall rather than an error.
 */
const SSR_FETCH_TIMEOUT_MS = 8_000

const DEX_API_BASE = process.env.NEXT_PUBLIC_DEX_API_BASE ?? 'https://api.xcpdex.com'
const COUNTERPARTY_API_BASE = process.env.NEXT_PUBLIC_COUNTERPARTY_API_BASE ?? 'https://api.counterparty.io:4000/v2'

interface WorkerBinding {
  fetch(request: Request): Promise<Response>
}

interface InternalApiEnv extends CloudflareEnv {
  DEX_API?: WorkerBinding
  XCP_API?: WorkerBinding
}

/** Use an internal Worker hop during deployed server renders.
 * Note: Service Binding `binding.fetch()` bypasses Next.js's patched `fetch`,
 * so callers must not rely on `next: { revalidate }` here — freshness is
 * governed by the upstream Worker's own edge `caches.default` TTL. */
async function internalFetch(url: string, init: RequestInit): Promise<Response> {
  // The binding exists while developing too, but nothing is listening behind it.
  if (process.env.NODE_ENV === 'development') return fetch(url, init)
  try {
    const { env, cf } = await getCloudflareContext({ async: true })
    if (cf) {
      const bindings = env as InternalApiEnv
      const hostname = new URL(url).hostname
      const binding = hostname === 'api.xcpdex.com'
        ? bindings.DEX_API
        : hostname === 'api.xcp.io'
          ? bindings.XCP_API
          : undefined

      if (binding) return binding.fetch(new Request(url, init))
    }
  } catch {
    // Next development and static generation use the configured public URL.
  }

  return fetch(url, init)
}

export function fetchDexStatus(): Promise<Response> {
  return internalFetch(`${DEX_API_BASE}/status`, {
    signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
  })
}

export async function fetchPairStats(pairSlug: string): Promise<PairStats | null> {
  try {
    const res = await internalFetch(`${DEX_API_BASE}/pair/${pairSlug}`, {
      signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
    })
    if (!res.ok) return discard(res).then(() => null)
    return res.json()
  } catch {
    return null
  }
}

export interface PoolMetaResult {
  lp_asset: string
  pair: string
  asset_a: string
  asset_b: string
  reserve_a: number
  reserve_b: number
  match_count: number
}

/** One pool, for generateMetadata. Null on any failure — metadata must never 500 a page. */
export async function fetchPool(lpAsset: string): Promise<PoolMetaResult | null> {
  try {
    const res = await internalFetch(`${DEX_API_BASE}/pools/${lpAsset}`, {
      signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
    })
    if (!res.ok) {
      await discard(res)
      return null
    }
    const body = await res.json()
    return (body?.pool ?? body) as PoolMetaResult
  } catch {
    return null
  }
}

/** Every collection there is, once per request. Null when they could not be had. */
export const fetchCollections = cache(async (): Promise<{ slug: string; name: string }[] | null> => {
  try {
    const res = await internalFetch(`${DEX_API_BASE}/tags`, { signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS) })
    if (!res.ok) return discard(res).then(() => null)
    return (await res.json()).tags ?? null
  } catch {
    return null
  }
})

export interface CoinPrices {
  xcp: number | null
  btc: number | null
  supply: number | null
}

/**
 * Today's XCP and BTC in dollars, for the /price share card.
 *
 * The same upstream calendar /api/usd-anchors proxies, read directly here
 * because generateMetadata runs on the server and has no reason to hop through
 * our own route to reach it.
 */
export async function fetchCoinPrices(): Promise<CoinPrices | null> {
  try {
    /**
     * `no-store`, NOT `next: { revalidate: 900 }`, and the difference is three
     * days of wrong numbers.
     *
     * The revalidate hint puts this response in Next's data cache, which
     * OpenNext backs with the R2 incremental bucket — the same store whose
     * staleness is documented in open-next.config.ts. It does not reliably
     * revalidate here. Measured 2026-08-25: the page itself was rendering
     * dynamically (`no-store` on the response) and STILL served XCP at $1.78
     * and BTC at $77,477 while the upstream said $2.4182 and $80,606.78 —
     * both frozen together at the 08-22 deploy, because one stale cache entry
     * backs the whole call.
     *
     * A page-level `revalidate` export would not have fixed it; the page was
     * already re-rendering per request and re-reading the same stale entry.
     *
     * The upstream is a Worker behind Cloudflare's own edge cache, so going
     * uncached here costs an edge hit, not a cold origin round trip.
     */
    const [res, tickerRes] = await Promise.all([
      internalFetch('https://api.xcp.io/v2/price', {
        signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
        cache: 'no-store',
      }),
      internalFetch('https://api.xcp.io/v2/price/ticker', {
        signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
        cache: 'no-store',
      }),
    ])
    // Both responses are in hand: a failure on either one still has to be
    // released, and the ticker is optional so its miss path is the usual one.
    if (!res.ok) {
      await Promise.all([discard(res), discard(tickerRes)])
      return null
    }
    const r = (await res.json())?.result
    // The ticker only supplies the XCP price; the main response covers the
    // rest, so a miss here degrades rather than fails.
    let ticker: { xcp?: { usd?: number | null } | null } | null = null
    if (tickerRes.ok) {
      ticker = (await tickerRes.json())?.result ?? null
    } else {
      await discard(tickerRes)
    }
    const last = r?.history?.[r.history.length - 1]
    return {
      xcp: ticker?.xcp?.usd ?? r?.xcp?.usd ?? null,
      btc: r?.btc?.usd ?? null,
      supply: last?.supply ?? null,
    }
  } catch {
    return null
  }
}

export async function fetchDispenserStats(asset: string): Promise<DispenserStats | null> {
  try {
    const res = await internalFetch(`${DEX_API_BASE}/dispenser-stats/${asset}`, {
      signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
    })
    if (!res.ok) return discard(res).then(() => null)
    return res.json()
  } catch {
    return null
  }
}

async function fetchXcpPool(asset: string): Promise<{ asset_reserve: number; counter_reserve: number } | null> {
  try {
    const res = await internalFetch(`${DEX_API_BASE}/assets/${encodeURIComponent(asset)}/pool-venue`, { signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS) })
    if (!res.ok) return discard(res).then(() => null)
    const { preferred } = await res.json()
    return preferred?.counter_asset === 'XCP' ? preferred : null
  } catch {
    return null
  }
}

async function fetchOpenMint(asset: string): Promise<AssetState['mint']> {
  try {
    const res = await fetch(`${COUNTERPARTY_API_BASE}/assets/${encodeURIComponent(asset)}/fairminters?status=open&limit=1&verbose=true`, { signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS), next: { revalidate: 3600 } })
    if (!res.ok) return discard(res).then(() => null)
    const mint = (await res.json())?.result?.[0]
    if (mint?.status !== 'open') return null
    const price = Number(mint.price_normalized)
    return Number.isFinite(price) ? { price, minted: Number(mint.earned_quantity_normalized) || 0, cap: Number(mint.hard_cap_normalized) || null } : null
  } catch {
    return null
  }
}

/** What the market has to say about an asset, for a title or a share. */
export async function fetchAssetState(asset: string): Promise<AssetState> {
  // XCP in XCP is always one, so there only dispensers have anything to say.
  const market = asset !== 'XCP'
  const [pair, dispensers, prices, pool] = await Promise.all([market ? fetchPairStats(`${asset}_XCP`) : null, fetchDispenserStats(asset), fetchCoinPrices(), market ? fetchXcpPool(asset) : null])
  // A pool sells too, for what its two sides come to and its fee.
  const [sells] = pool ? poolOffers(asset, asset, pool, true) : []
  const pooled = sells?.paid && sells.amount ? sells.paid.amount / sells.amount : null
  const ask = pooled && pair?.best_ask ? Math.min(pooled, pair.best_ask) : pooled ?? pair?.best_ask
  const floor = floorOf(ask, dispensers?.active_dispensers ? dispensers.cheapest_price : null, prices)
  // Something traded mostly with itself has no volume or worth to speak of.
  const honest = !pair?.hidden && !dispensers?.hidden
  const volume: Traded[] = [
    { amount: pair?.total_volume ?? 0, unit: 'XCP' as const, usd: (pair?.total_volume ?? 0) * (prices?.xcp ?? 0), sales: pair?.total_trade_count ?? 0 },
    { amount: dispensers?.total_btc_spent ?? 0, unit: 'BTC' as const, usd: (dispensers?.total_btc_spent ?? 0) * (prices?.btc ?? 0), sales: dispensers?.total_dispense_count ?? 0 },
  ].filter((t) => t.usd > 0).sort((a, b) => b.usd - a.usd)
  // A pool deep enough to mean it, or a price several people have paid this month.
  const going = pool && pool.counter_reserve >= 100 ? pool.counter_reserve / pool.asset_reserve : (pair?.trade_count_30d ?? 0) >= 3 ? pair?.last_price : null
  return {
    floor,
    traded: honest ? volume[0] ?? null : null,
    // The price page's own count, so that both come to the same.
    supply: market || !prices?.supply ? undefined : String(prices.supply),
    rate: !market ? floor?.usd : honest && going && prices?.xcp ? going * prices.xcp : null,
    mint: floor || !market ? null : await fetchOpenMint(asset),
    last: latestSale(
      pair?.last_price ? { amount: pair.last_price, unit: 'XCP', time: pair.last_trade_time } : null,
      dispensers?.last_dispense_price ? { amount: dispensers.last_dispense_price, unit: 'BTC', time: dispensers.last_dispense_time } : null,
    ),
  }
}

export interface AssetInfoResult {
  asset: string
  asset_longname: string | null
  description: string
  issuer: string | null
  divisible: boolean
  locked: boolean
  supply: number
  supply_normalized: string
  owner: string | null
  first_issuance_block_time?: number | null
}

/**
 * Does this asset exist at all?
 *
 * Deliberately three-valued. `fetchAssetInfo` collapses "Counterparty says
 * Not found" and "Counterparty did not answer" into the same null, which is
 * fine for metadata — a missing fact degrades to a generic card — and wrong
 * for a 404, where the second case would take a real asset off the site for
 * as long as the response stayed cached.
 */
export async function assetExists(asset: string): Promise<'yes' | 'no' | 'unknown'> {
  try {
    const res = await fetch(`${COUNTERPARTY_API_BASE}/assets/${asset}?verbose=true`, {
      signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
      next: { revalidate: 3600 },
    })
    // A 404 here is the ordinary answer for a name nobody issued, so this is
    // the hot path rather than an exceptional one.
    if (res.status === 404) return discard(res).then(() => 'no' as const)
    if (!res.ok) return discard(res).then(() => 'unknown' as const)
    const data = await res.json()
    if (data?.result?.asset) return 'yes'
    // The node answers 200 with {"error": "Not found"} for a name nobody has
    // ever issued, so the status code alone does not settle it.
    return data?.error ? 'no' : 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * The node's own words about an asset and its holders, to send with the page.
 * As text: quantities too large for a JSON number have to reach the browser's
 * own parser unread. Never waits long, since the page can ask again itself.
 */
export async function fetchAssetFacts(asset: string): Promise<{ info: string | null; holders: string | null }> {
  const read = async (url: string) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_500), next: { revalidate: 300 } })
      if (!res.ok) return discard(res).then(() => null)
      return await res.text()
    } catch {
      return null
    }
  }
  const [info, holders] = await Promise.all([read(assetInfoUrl(asset)), read(holdersUrl(asset))])
  return { info, holders }
}

export async function fetchAssetInfo(asset: string): Promise<AssetInfoResult | null> {
  try {
    const res = await fetch(`${COUNTERPARTY_API_BASE}/assets/${asset}?verbose=true`, {
      signal: AbortSignal.timeout(SSR_FETCH_TIMEOUT_MS),
      next: { revalidate: 3600 },
    })
    if (!res.ok) {
      await discard(res)
      return null
    }
    const data = await res.json()
    return data.result ?? null
  } catch {
    return null
  }
}
