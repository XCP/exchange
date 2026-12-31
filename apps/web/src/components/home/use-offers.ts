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
  key: string
  verb: 'Buy' | 'Sell'
  /** Whose price it is. */
  from: string
  price: Pick['price'] | null
  /** Sets the form up. */
  pick: Pick
  /** The one in the form now. */
  chosen: boolean
  /** A better deal than this one, where there is one. */
  better: { price: NonNullable<Pick['price']>; pick: Pick } | null
}

/** What someone does by taking the offer in a pick; null when it is a trade that has happened, not an offer. */
const verbOf = ({ plan }: Pick): Offer['verb'] | null =>
  plan.kind === 'dispenser' ? 'Buy' : plan.kind === 'order' ? (plan.side === 'sell' ? 'Sell' : 'Buy') : null

export const same = (a: Pick, b: Pick | null) => b != null && JSON.stringify(a.plan) === JSON.stringify(b.plan)

/**
 * One way to buy an asset and one way to sell it, always in that order. Each is
 * the best there is, an order, a dispenser or the pool once its fee is counted,
 * unless the row that was opened is itself an offer: then it is that one, for
 * as long as the row is open.
 */
export function useOffers(asset: string, label: string, pick: Pick | null, opened: Pick | null): { offers: Offer[]; loading: boolean } {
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
  function offer(verb: Offer['verb'], row: FeedRow | null, from: string): Offer[] {
    const best = row && toPick(row)
    const own = opened && verbOf(opened) === verb ? opened : null
    const shown = own ?? best
    if (!shown) return []
    const [mine, top] = [shown.price?.usd, best?.price?.usd]
    const beaten = own && !same(own, best ?? null) && mine != null && top != null && (verb === 'Buy' ? top < mine * 0.999 : top > mine * 1.001)
    const where = row?.trade?.kind === 'swap' ? `Pool, after ${poolFeeLabel(asset, 'XCP')} fee` : from
    return [{
      key: verb, verb, from: own && !same(own, best ?? null) ? own.summary : where, price: shown.price ?? null, pick: shown, chosen: same(shown, pick),
      better: beaten && best?.price ? { price: best.price, pick: best } : null,
    }]
  }
  const offers = [...offer('Buy', ask, 'Cheapest seller'), ...offer('Sell', bid, 'Highest buyer')]
  return { offers, loading: ordersLoading || dispensersLoading || poolsLoading }
}
