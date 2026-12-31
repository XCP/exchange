import { useMemo } from 'react'
import useSWR from 'swr'
import { dexUrl, fetcher } from '@/lib/api/client'
import { expect, isWaitingOrder, type Expected, type Resting } from '@/lib/expected-match'
import type { PoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import type { LatestOrder } from '@/lib/hooks/useLatestOrders'
import { useTradingMempool } from '@/lib/hooks/useMempool'
import { mempoolRows, type FeedRow } from '@/lib/live-feed'
import { openOrders } from '@/lib/open-offers'

/** Enough for a busy mempool without a request for every token in a flood. */
const MOST_ASSETS = 12

async function restingFor(asset: string): Promise<[string, Resting]> {
  const [book, venues] = await Promise.all([
    fetcher<{ orders: LatestOrder[] }>(dexUrl(`/orders/latest?status=open&exact=1&base_asset=${encodeURIComponent(asset)}&quote_asset=XCP&count=0&limit=200`)),
    fetcher<{ pools: PoolVenue[] }>(dexUrl(`/assets/${encodeURIComponent(asset)}/pool-venue`)),
  ])
  const orders = openOrders(book.orders, null).flatMap((r) => (r.tone !== 'plain' && r.paid && r.amount ? [{ tone: r.tone, price: r.paid.amount / r.amount }] : []))
  return [asset, { orders, pool: venues.pools.find((p) => p.counter_asset === 'XCP') ?? null }]
}

/** For each of these rows that is an order waiting for a block, by key, what it is likely to do there. */
export function useExpected(rows: FeedRow[]): Map<string, Expected> {
  const { entries } = useTradingMempool()
  const assets = [...new Set(rows.filter(isWaitingOrder).map((r) => r.asset))].sort().slice(0, MOST_ASSETS)
  const { data } = useSWR(
    assets.length ? ['expected', ...assets] : null,
    // One that fails is left unsaid rather than taking the others with it.
    async ([, ...names]: string[]) => (await Promise.allSettled(names.map(restingFor))).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
    { refreshInterval: 60_000, shouldRetryOnError: false, keepPreviousData: true },
  )
  return useMemo(() => {
    const found = new Map(data)
    const waiting = mempoolRows(entries)
    return new Map(rows.flatMap((r) => {
      const resting = found.get(r.asset)
      const likely = resting && expect(r, waiting, resting)
      return likely ? [[r.key, likely] as const] : []
    }))
  }, [data, entries, rows])
}
