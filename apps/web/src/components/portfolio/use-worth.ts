import { useMemo } from 'react'
import { useUsdPer } from '@/components/home/use-pick'
import { usePools } from '@/lib/hooks/usePools'
import { usePortfolioBalances, usePortfolioBids, usePortfolioValues, type PortfolioBid } from '@/lib/hooks/usePortfolio'
import { sellNow } from '@/lib/sell-now'
import { getQuoteRank } from '@/utils/trading-pair'

export interface Holding {
  asset: string
  label: string
  held: number
  /** What the last one went for, in dollars at today's rate, and when. */
  last: { usd: number; time: number } | null
  /** The least one is for sale at, in dollars. */
  floor: number | null
  /** What all of it would fetch now from offers and pools, in XCP. */
  now: number
  /** The best offer in some other token, where nobody offers XCP. */
  other: PortfolioBid | null
  /** The best offer in XCP. */
  best: PortfolioBid | null
}

/** What one address holds, and what the market would give for it this minute. */
export function useWorth(address: string) {
  const { balances, isLoading, error } = usePortfolioBalances(address)
  const bids = usePortfolioBids(address)
  const values = usePortfolioValues(address)
  const pools = usePools(0, 100, 'volume_30d_value', 'desc', { status: 'active', timeframe: '30d', includeHidden: true })
  const { XCP: xcpUsd, BTC: btcUsd } = useUsdPer()
  const holdings = useMemo(() => {
    const offers = new Map<string, PortfolioBid[]>()
    // Orders for BTC are not traded here, so an offer in it is not one to take.
    for (const bid of bids.bids) if (bid.quote_asset !== 'BTC') offers.set(bid.base_asset, [...(offers.get(bid.base_asset) ?? []), bid])
    const known = new Map(values.values.map((v) => [v.asset, v]))
    const pool = new Map(pools.pools.flatMap((p) => (p.asset_a === 'XCP' ? [[p.asset_b, { asset_reserve: p.reserve_b, counter_reserve: p.reserve_a }] as const] : p.asset_b === 'XCP' ? [[p.asset_a, { asset_reserve: p.reserve_a, counter_reserve: p.reserve_b }] as const] : [])))
    const dollars = (price: number | null | undefined, rate: number | null | undefined) => (price && rate ? price * rate : null)
    return balances.map((b): Holding => {
      const held = Number(b.quantity_normalized)
      const base = { asset: b.asset, label: b.asset_longname ?? b.asset, held }
      if (b.asset === 'XCP') return { ...base, last: null, floor: null, now: held, other: null, best: null }
      const v = known.get(b.asset)
      const sales = [[dollars(v?.xcp_price, xcpUsd), v?.xcp_time], [dollars(v?.btc_price, btcUsd), v?.btc_time], [dollars(v?.dispense_price, btcUsd), v?.dispense_time]] as const
      const last = sales.flatMap(([usd, time]) => (usd && time ? [{ usd, time }] : [])).sort((a, z) => z.time - a.time)[0] ?? null
      const asks = [dollars(v?.order_floor, xcpUsd), dollars(v?.dispenser_floor, btcUsd)].filter((n) => n != null)
      const wanted = offers.get(b.asset) ?? []
      const inXcp = wanted.filter((o) => o.quote_asset === 'XCP').sort((a, z) => z.price - a.price)
      return {
        ...base, last, floor: asks.length ? Math.min(...asks) : null,
        now: sellNow(b.asset, held, inXcp, pool.get(b.asset) ?? null, !b.quantity_normalized.includes('.')),
        best: inXcp[0] ?? null,
        other: inXcp.length ? null : [...wanted].sort((a, z) => getQuoteRank(a.quote_asset) - getQuoteRank(z.quote_asset) || z.price - a.price)[0] ?? null,
      }
    })
  }, [balances, bids.bids, values.values, pools.pools, xcpUsd, btcUsd])
  return {
    // In order of what things sell for, so there is no order until that is known, or known not to be coming.
    holdings, isLoading: isLoading || bids.isLoading || values.isLoading || pools.isLoading, error, xcpUsd: xcpUsd ?? null,
    /** Whether what buyers offer is all in, so that a total is one. */
    priced: !isLoading && !bids.isLoading && !pools.isLoading && !error && !bids.error && !pools.error,
  }
}
