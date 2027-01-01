import type { FeedRow } from '@/lib/live-feed'
import { poolFeeBps } from '@/utils/pool-fee'

/** What an order waiting for a block is likely to do when it gets there. */
export interface Expected { will: 'match' | 'list'; why: string }

/** What is already there for it to meet, all of one asset against XCP. */
export interface Resting {
  orders: { tone: 'buy' | 'sell'; price: number }[]
  pool: { asset_reserve: number; counter_reserve: number } | null
}

/** Room for a ratio that does not divide evenly, far under any real difference in price. */
const HAIR = 1e-9

const priceOf = (r: FeedRow) => (r.paid && r.amount ? r.paid.amount / r.amount : null)

/** Whether this row is an XCP order still waiting, the only kind this can say anything about. */
export const isWaitingOrder = (r: FeedRow) =>
  r.pending && r.offer && r.trade?.kind === 'swap' && r.paid?.asset === 'XCP' && r.tone !== 'plain'

/** Whether an order would pay, or accept, this price. */
export function meetsPrice(row: FeedRow, other: number | null): boolean {
  const price = priceOf(row)
  return price != null && other != null && (row.tone === 'buy' ? other <= price * (1 + HAIR) : other >= price * (1 - HAIR))
}

/**
 * Whether a waiting order meets someone's price, or will sit on the book until
 * someone meets its own. The node does not say: it opens waiting orders without
 * matching them. It is a likelihood, since whoever is first in the block may
 * take the same offer, and nothing pending is sure to be mined at all.
 */
export function expect(row: FeedRow, waiting: FeedRow[], resting: Resting): Expected | null {
  if (!isWaitingOrder(row) || priceOf(row) == null || !row.amount) return null
  const buying = row.tone === 'buy'
  const meets = (tone: string, other: number | null) => tone === (buying ? 'sell' : 'buy') && meetsPrice(row, other)
  if (resting.orders.some((o) => meets(o.tone, o.price))) return { will: 'match', why: 'Expected to match an open order when its block arrives. Not guaranteed.' }
  if (resting.pool && meets(buying ? 'sell' : 'buy', poolPrice(row, resting.pool))) return { will: 'match', why: 'Expected to trade with the pool when its block arrives. Not guaranteed.' }
  if (waiting.some((w) => w.key !== row.key && w.asset === row.asset && isWaitingOrder(w) && meets(w.tone, priceOf(w)))) {
    return { will: 'match', why: 'Expected to match another order that is also waiting. Not guaranteed.' }
  }
  return { will: 'list', why: 'A new offer. Nothing meets its price yet, so it should join the open orders.' }
}

/** What the pool charges or pays for the smallest piece of this order, after its fee. */
function poolPrice(row: FeedRow, { asset_reserve: held, counter_reserve: xcp }: NonNullable<Resting['pool']>): number | null {
  const piece = Math.min(row.amount ?? 0, 1)
  const keep = 1 - poolFeeBps(row.asset, 'XCP') / 10_000
  if (!(held > 0) || !(xcp > 0) || !(piece > 0)) return null
  if (row.tone === 'sell') return (xcp * keep) / (held + piece * keep)
  return piece < held ? xcp / ((held - piece) * keep) : null
}
