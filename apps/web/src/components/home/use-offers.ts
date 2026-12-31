import { useMemo } from 'react'
import type { Pick } from '@/components/home/trade-state'
import { useToPick, useUsdPer } from '@/components/home/use-pick'
import { bestOffers } from '@/lib/best-offers'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useDispensersLatest } from '@/lib/hooks/useDispensersLatest'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { useTradingMempool } from '@/lib/hooks/useMempool'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { useSettledSoon } from '@/lib/hooks/useSettledSoon'
import { incoming, type Taking } from '@/lib/incoming'
import { mempoolRows, type FeedRow } from '@/lib/live-feed'
import { openDispensers, openOrders } from '@/lib/open-offers'
import { openingAmount } from '@/lib/opening-amount'
import { poolOffers } from '@/lib/pool-offers'
import { poolFeeLabel } from '@/utils/pool-fee'

export interface Offer {
  verb: 'Buy' | 'Sell'
  /** Said beside the price where it is not simply someone's: the pool's, with its fee counted. */
  note?: string
  price: Pick['price'] | null
  /** Sets the form up. */
  pick: Pick
  /** The one in the form now. */
  chosen: boolean
  /** Not on the chain yet: the only offer there is, still waiting for its block since then. */
  waiting?: number | null
  /** Waiting trades that will take from this one. */
  taking?: Taking & { left: number | null; pool: boolean; next: Pick['price'] | null }
  /** A better one on its way. */
  arriving?: { pick: Pick; since: number | null; chosen: boolean }
}

/** The sale about to happen, at the price of the offer being taken. */
export interface Deal { price: Pick['price'] | null; since: number | null }

/** The same offer, however much of it was asked for. */
const same = (a: Pick, b: Pick | null) => b != null && JSON.stringify({ ...a.plan, amount: '' }) === JSON.stringify({ ...b.plan, amount: '' })

/** These buttons are about a first few of it, where a row in a list is about that whole order. */
function some(p: Pick | null): Pick | null {
  const amount = openingAmount(p?.price?.usd)
  return p?.plan.kind === 'order' && Number(p.plan.amount) > Number(amount) ? { ...p, plan: { ...p.plan, amount } } : p
}

/**
 * The best way to buy an asset and the best way to sell it right now, always in
 * that order: an order, a dispenser, or the pool once its fee is counted. What
 * was clicked to get here fills the form and changes nothing here, so these
 * stay a fixed point to judge it against.
 */
export function useOffers(asset: string, label: string, pick: Pick | null): { offers: Offer[]; loading: boolean; deal: Deal | null } {
  const toPick = useToPick()
  const usdPer = useUsdPer()
  const height = useLatestBlock()?.height ?? null
  const { orders, isLoading: ordersLoading, error: ordersError } = useLatestOrders('open', { baseAsset: asset, includeTotal: false })
  const { dispensers, isLoading: dispensersLoading, error: dispensersError } = useDispensersLatest({ asset, status: 'open', includeTotal: false }, 200)
  const { pools, isLoading: poolsLoading } = useAssetPoolVenue(asset)
  const { info } = useAssetInfo(asset)
  const pool = asset === 'XCP' ? undefined : pools.find((p) => p.counter_asset === 'XCP')
  const divisible = info?.divisible
  const { entries } = useTradingMempool()
  const waiting = useMemo(() => mempoolRows(entries), [entries])
  useSettledSoon(waiting.filter((r) => r.asset === asset).map((r) => r.txHash))
  const { ask, bid, after, soon } = useMemo(() => {
    // Rows kept on screen from the asset before must not price this one.
    const book = openOrders(orders, height).filter((r) => r.asset === asset)
    const open = [
      ...book, ...openDispensers(dispensers).filter((r) => r.asset === asset),
      ...(pool && divisible != null ? poolOffers(asset, label, pool, divisible) : []),
    ]
    const best = bestOffers(open, usdPer)
    return {
      ...best,
      /** What would be best with these two gone. */
      after: bestOffers(open.filter((r) => r !== best.ask && r !== best.bid), usdPer),
      // One already on the chain can linger among the waiting for a few seconds.
      soon: incoming(asset, waiting.filter((r) => !open.some((o) => o.txHash === r.txHash)), { ...best, orders: book, pool: pool ?? null }, usdPer),
    }
  }, [orders, dispensers, height, usdPer, asset, label, pool, divisible, waiting])
  // A list that failed to load is not an empty one, so nothing is said to be missing on its account.
  const loading = ordersLoading || dispensersLoading || poolsLoading || (ordersError != null && orders.length === 0) || (dispensersError != null && dispensers.length === 0)
  const offer = (verb: Offer['verb'], row: FeedRow | null, better: FeedRow | null, by: Taking | null, next: FeedRow | null): Offer[] => {
    const coming = better && some(toPick(better))
    const best = row && some(toPick(row))
    if (!best) {
      // XCP is what the others are priced in, so nobody can name a price for it in itself.
      if (loading || asset === 'XCP') return []
      if (coming) return [{ verb, price: coming.price ?? null, pick: coming, chosen: same(coming, pick), waiting: better.timestamp }]
      const side = verb === 'Buy' ? 'buy' as const : 'sell' as const
      const blank: Pick = { key: `own:${asset}:${side}`, plan: { kind: 'order', side, asset, label, quote: 'XCP', quoteLabel: 'XCP', price: '', amount: '' }, summary: '' }
      return [{ verb, price: null, pick: blank, chosen: same(blank, pick) }]
    }
    const pooled = row.trade?.kind === 'swap'
    return [{
      verb, note: pooled ? `${poolFeeLabel(asset, 'XCP')} pool fee` : undefined, price: best.price ?? null, pick: best, chosen: same(best, pick),
      taking: by ? { ...by, pool: pooled, left: by.claimed == null || row.amount == null ? null : Math.max(0, row.amount - by.claimed), next: (next && toPick(next)?.price) ?? null } : undefined,
      arriving: coming ? { pick: coming, since: better.timestamp, chosen: same(coming, pick) } : undefined,
    }]
  }
  const offers = [
    ...offer('Buy', ask, soon.ask, soon.takingAsk, after.ask),
    ...offer('Sell', bid, soon.bid, soon.takingBid, after.bid),
  ]
  return { offers, loading, deal: soon.deal && { price: toPick(soon.deal.maker)?.price ?? null, since: soon.deal.since } }
}
