import type { FeedRow } from '@/lib/live-feed'

/** Dollars per unit of each currency an offer can be priced in. */
export type UsdPer = Record<string, number | null | undefined>

/** What one unit of the row's asset costs in dollars, or null where its currency has no dollar price. */
export function usdEach(row: FeedRow, usdPer: UsdPer): number | null {
  const rate = row.paid ? usdPer[row.paid.asset] : null
  return row.paid && row.amount && rate != null ? (row.paid.amount / row.amount) * rate : null
}

/**
 * The cheapest offer to sell and the highest offer to buy, across orders and
 * dispensers alike. They are priced in different currencies, so dollars decide;
 * an offer in anything else only counts when there is nothing to compare.
 * Offers this site cannot take are left out. That is mostly orders to pay in
 * BTC, which put no money down and so can promise any price at all.
 */
export function bestOffers(rows: FeedRow[], usdPer: UsdPer): { ask: FeedRow | null; bid: FeedRow | null } {
  const best = (tone: FeedRow['tone'], better: (a: number, b: number) => boolean) =>
    rows.filter((r) => r.trade && r.offer && !r.pending && r.tone === tone && r.paid && r.amount).reduce<FeedRow | null>((top, r) => {
      if (!top) return r
      const [now, was] = [usdEach(r, usdPer), usdEach(top, usdPer)]
      return now != null && (was == null || better(now, was)) ? r : top
    }, null)
  return { ask: best('sell', (a, b) => a < b), bid: best('buy', (a, b) => a > b) }
}
