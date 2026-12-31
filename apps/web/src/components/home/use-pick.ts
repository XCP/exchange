import { useCallback, useMemo } from 'react'
import type { Pick } from '@/components/home/trade-state'
import { usdEach, type UsdPer } from '@/lib/best-offers'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useBtcPrice, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import type { FeedRow } from '@/lib/live-feed'
import { isPool } from '@/lib/pool-offers'

/** Dollars per XCP and per BTC, the two currencies here that have a dollar price. */
export function useUsdPer(): UsdPer {
  const { xcpUsd } = useXcpPrice()
  const btcUsd = useBtcPrice()
  return useMemo(() => ({ XCP: xcpUsd, BTC: btcUsd }), [xcpUsd, btcUsd])
}

/** What the row is, in words, to go beside its price. */
function describe(r: FeedRow, amount: string): string {
  if (r.trade?.kind === 'order') return r.tone === 'buy' ? `Someone wants to buy ${amount}` : `Someone is selling ${amount}`
  if (r.trade?.kind === 'dispenser') return `${amount} left in this dispenser`
  if (isPool(r)) return 'Pool, after fee'
  if (r.amount == null || !r.paid) return 'Bought together with other assets'
  if (r.pending && r.offer) return `Waiting for a block: ${r.tone === 'buy' ? 'an offer to buy' : 'an offer to sell'} at`
  return r.pending ? `Being ${r.tone === 'buy' ? 'bought' : 'sold'} right now for` : `Last ${r.tone === 'buy' ? 'bought' : 'sold'} for`
}

/** Turns a list row into what the viewer shows and the form is set up from; null when there is nothing to do with it. */
export function useToPick(): (row: FeedRow) => Pick | null {
  const usdPer = useUsdPer()
  const { quantity, price, money } = useDisplayPreferences()
  return useCallback((r) => {
    if (!r.trade) return null
    const usd = usdEach(r, usdPer)
    return {
      key: r.key,
      plan: r.trade,
      waiting: r.pending && r.offer,
      summary: describe(r, r.amount == null ? '' : quantity(r.amount)),
      price: r.paid && r.amount ? { ...price(r.paid.amount / r.amount, r.paid.asset), money: usd == null ? '' : money(usd, true), usd } : undefined,
    }
  }, [usdPer, quantity, price, money])
}
