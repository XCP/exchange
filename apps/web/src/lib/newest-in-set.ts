import { usdEach, type UsdPer } from '@/lib/best-offers'
import type { LatestDispenser } from '@/lib/hooks/useDispensersLatest'
import type { LatestOrder } from '@/lib/hooks/useLatestOrders'
import { openDispensers, openOrders } from '@/lib/open-offers'

export interface Listing { asset: string; label: string; each: number; unit: string; usd: number }

/** Past this a price is a joke or a way of saying not for sale. */
const ABSURD_USD = 1_000_000

/**
 * What was last put up for sale, once per card. Orders asking for BTC are left
 * out like everywhere else, as are prices with no dollar value to judge them by.
 */
export function newestInSet(orders: LatestOrder[], dispensers: LatestDispenser[], height: number | null, usdPer: UsdPer): Listing[] {
  const seen = new Set<string>()
  return [...openOrders(orders, height), ...openDispensers(dispensers)]
    .filter((r) => r.tone === 'sell' && r.trade)
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
    .flatMap((r) => {
      const usd = usdEach(r, usdPer)
      if (seen.has(r.asset) || usd == null || usd > ABSURD_USD || !r.paid || !r.amount) return []
      seen.add(r.asset)
      return [{ asset: r.asset, label: r.label, each: r.paid.amount / r.amount, unit: r.paid.asset, usd }]
    })
}
