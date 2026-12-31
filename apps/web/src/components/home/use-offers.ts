import { useMemo } from 'react'
import type { Pick } from '@/components/home/trade-state'
import { useToPick, useUsdPer } from '@/components/home/use-pick'
import { bestOffers } from '@/lib/best-offers'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useDispensersLatest } from '@/lib/hooks/useDispensersLatest'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import type { FeedRow } from '@/lib/live-feed'
import { openDispensers, openOrders } from '@/lib/open-offers'
import { poolOffers } from '@/lib/pool-offers'
import { poolFeeLabel } from '@/utils/pool-fee'

export interface Offer {
  verb: 'Buy' | 'Sell'
  /** Whose price it is, or that nobody has named one. */
  from: string
  price: Pick['price'] | null
  /** Sets the form up. */
  pick: Pick
  /** The one in the form now. */
  chosen: boolean
}

const same = (a: Pick, b: Pick | null) => b != null && JSON.stringify(a.plan) === JSON.stringify(b.plan)

/**
 * The best way to buy an asset and the best way to sell it right now, always in
 * that order: an order, a dispenser, or the pool once its fee is counted. What
 * was clicked to get here fills the form and changes nothing here, so these
 * stay a fixed point to judge it against.
 */
export function useOffers(asset: string, label: string, pick: Pick | null): { offers: Offer[]; loading: boolean } {
  const toPick = useToPick()
  const usdPer = useUsdPer()
  const height = useLatestBlock()?.height ?? null
  const { orders, isLoading: ordersLoading } = useLatestOrders('open', { baseAsset: asset, includeTotal: false })
  const { dispensers, isLoading: dispensersLoading } = useDispensersLatest({ asset, status: 'open', includeTotal: false }, 200)
  const { pools, isLoading: poolsLoading } = useAssetPoolVenue(asset)
  const { info } = useAssetInfo(asset)
  const pool = asset === 'XCP' ? undefined : pools.find((p) => p.counter_asset === 'XCP')
  const divisible = info?.divisible
  const { ask, bid } = useMemo(
    // Rows kept on screen from the asset before must not price this one.
    () => bestOffers([
      ...[...openOrders(orders, height), ...openDispensers(dispensers)].filter((r) => r.asset === asset),
      ...(pool && divisible != null ? poolOffers(asset, label, pool, divisible) : []),
    ], usdPer),
    [orders, dispensers, height, usdPer, asset, label, pool, divisible],
  )
  const loading = ordersLoading || dispensersLoading || poolsLoading
  const offer = (verb: Offer['verb'], row: FeedRow | null, from: string): Offer[] => {
    const best = row && toPick(row)
    if (!best) {
      // XCP is what the others are priced in, so nobody can name a price for it in itself.
      if (loading || asset === 'XCP') return []
      const side = verb === 'Buy' ? 'buy' as const : 'sell' as const
      const blank: Pick = { key: `own:${asset}:${side}`, plan: { kind: 'order', side, asset, label, quote: 'XCP', quoteLabel: 'XCP', price: '', amount: '' }, summary: '' }
      return [{ verb, from: verb === 'Buy' ? 'Nobody is selling' : 'Nobody is buying', price: null, pick: blank, chosen: same(blank, pick) }]
    }
    return [{ verb, from: row.trade?.kind === 'swap' ? `Pool, after ${poolFeeLabel(asset, 'XCP')} fee` : from, price: best.price ?? null, pick: best, chosen: same(best, pick) }]
  }
  const offers = [...offer('Buy', ask, 'Cheapest seller'), ...offer('Sell', bid, 'Highest buyer')]
  return { offers, loading }
}
