import type { FeedRow } from '@/lib/live-feed'

const each = (r: FeedRow) => (r.paid && r.amount ? r.paid.amount / r.amount : null)

export interface OrderBook {
  /** Everyone asking more than the pool's price, dearest first. */
  above: FeedRow[]
  /** Everyone at the pool's price or less, dearest first. */
  below: FeedRow[]
  /** Priced in something else, so they have no place in the order. */
  others: FeedRow[]
}

/**
 * One asset's XCP orders by price, split where its pool stands. Cut to `limit`
 * by dropping whatever is furthest from the pool, since that is the least
 * likely to trade.
 */
export function orderBook(rows: FeedRow[], poolPrice: number, limit: number): OrderBook {
  const priced = rows.filter((r) => r.paid?.asset === 'XCP' && each(r) != null).sort((a, b) => each(b)! - each(a)!)
  const above = priced.filter((r) => each(r)! > poolPrice)
  const below = priced.filter((r) => each(r)! <= poolPrice)
  const half = Math.floor(limit / 2)
  const keepAbove = Math.min(above.length, Math.max(half, limit - below.length))
  return {
    above: above.slice(above.length - keepAbove),
    below: below.slice(0, limit - keepAbove),
    others: rows.filter((r) => !priced.includes(r)).slice(0, Math.max(0, limit - priced.length)),
  }
}
