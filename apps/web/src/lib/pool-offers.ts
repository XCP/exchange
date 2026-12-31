import type { FeedRow } from '@/lib/live-feed'
import { poolFeeBps } from '@/utils/pool-fee'

/**
 * The trade a pool is priced for, in XCP. A pool has no single price: it takes
 * a fee and moves as it fills, so an honest figure needs a size, and this is an
 * everyday one. The form quotes whatever amount is actually typed.
 */
const TYPICAL_XCP = 10

/** Whether a row stands for a pool, which has no owner and no transaction. */
export const isPool = (row: { key: string }) => row.key.startsWith('pool:')

interface Pool { asset_reserve: number; counter_reserve: number }

/**
 * An XCP pool as an offer to sell and an offer to buy, at what the trade would
 * really come to after the fee and the price moving, so it can be compared with
 * an order or a dispenser. Swapping is how it is done, not a third thing to do.
 */
export function poolOffers(asset: string, label: string, pool: Pool, divisible: boolean): FeedRow[] {
  const { asset_reserve: held, counter_reserve: xcp } = pool
  if (!(held > 0) || !(xcp > 0)) return []
  const keep = 1 - poolFeeBps(asset, 'XCP') / 10_000
  const typical = (TYPICAL_XCP * held) / xcp
  const amount = divisible ? typical : Math.max(1, Math.round(typical))
  const row = (tone: 'buy' | 'sell', total: number): FeedRow => ({
    key: `pool:${asset}:${tone}`, txHash: '', pending: false, offer: true, source: null, timestamp: 0,
    verb: tone === 'sell' ? 'Sell' : 'Buy', tone, asset, label, amount, paid: { amount: total, asset: 'XCP' },
    trade: tone === 'sell'
      ? { kind: 'swap', give: 'XCP', giveLabel: 'XCP', get: asset, getLabel: label }
      : { kind: 'swap', give: asset, giveLabel: label, get: 'XCP', getLabel: 'XCP' },
  })
  const rows = [row('buy', (xcp * amount * keep) / (held + amount * keep))]
  // It cannot sell the last of what it holds at any price.
  if (amount < held) rows.unshift(row('sell', (xcp * amount) / ((held - amount) * keep)))
  return rows
}

/** Trades the ladder marks where nothing on the book does it instead, in XCP: an everyday one and a big one. */
const MARKS = [TYPICAL_XCP, 50]
/** Past this much of a move in price, a rung is no longer an offer anyone is weighing up. */
const REACH = 1.25
const MOST_RUNGS = 3

/**
 * The pool as the orders it stands in for. Its price climbs as it is bought
 * from, so it is the same as a run of offers: this many at this price or
 * better, then this many more at the next. Each row can then be read just like
 * an order beside it. Dearest first.
 *
 * Where a rung ends comes from both sides. The pool's depth sets how far an
 * everyday trade and a big one would push it, so a deep pool has close rungs
 * and a shallow one wide ones. And where an order stands within reach, a rung
 * ends at its price, showing how much the pool has before that order is next.
 */
export function poolLadder(asset: string, label: string, pool: Pool, divisible: boolean, book: FeedRow[]): FeedRow[] {
  const { asset_reserve: held, counter_reserve: xcp } = pool
  const keep = 1 - poolFeeBps(asset, 'XCP') / 10_000
  return poolOffers(asset, label, pool, divisible).flatMap((offer) => {
    const selling = offer.tone === 'sell'
    /** The pool's price before anything trades, on this side of its fee. */
    const start = (xcp / held) * (selling ? 1 / keep : keep)
    /** How many times dearer (or cheaper) the pool is once a price is reached, always 1 or more. */
    const move = (price: number) => (selling ? price / start : start / price)
    const orders = book
      .filter((r) => r.tone === offer.tone && r.paid?.asset === 'XCP' && r.amount)
      // A hair short of the order's own price, so the pool sorts as the one that comes first.
      .map((r) => move(r.paid!.amount / r.amount!) * (1 - 1e-9))
      .filter((m) => m > 1.0001 && m <= REACH)
    const marks = MARKS
      .map((size) => Math.min(REACH, selling ? (1 + (size * keep) / xcp) ** 2 : size < xcp ? (xcp / (xcp - size)) ** 2 : REACH))
      // One that lands next to an order would only say the same thing twice.
      .filter((m) => !orders.some((o) => Math.abs(o - m) < (m - 1) * 0.25))
    const stops = [...new Set([...orders, ...marks])].sort((a, b) => a - b).slice(0, MOST_RUNGS)
    let before = 0
    const rungs = stops.flatMap((m, i) => {
      // The product of the two sides stays put, so the price fixes how much of each is left.
      const total = selling ? held - held / Math.sqrt(m) : (held * Math.sqrt(m) - held) / keep
      const upTo = divisible ? total : Math.floor(total)
      const amount = upTo - before
      before = upTo
      const price = selling ? start * m : start / m
      return amount > 0 ? [{ ...offer, key: `${offer.key}:${i}`, amount, paid: { amount: price * amount, asset: 'XCP' } }] : []
    })
    // Too shallow for one whole unit within reach: then a single unit, at what it would really cost.
    const shown = rungs.length ? rungs : [offer]
    return selling ? shown.reverse() : shown
  })
}
