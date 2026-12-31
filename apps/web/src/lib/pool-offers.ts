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

/** How far the price moves by the end of each step of the ladder. */
const STEPS = [0.01, 0.05]

/**
 * The pool as the orders it stands in for. Its price climbs as it is bought
 * from, so it is the same as a run of offers: this many at this price or
 * better, then this many more at the next. Each row can then be read just like
 * an order beside it. Dearest first.
 */
export function poolLadder(asset: string, label: string, pool: Pool, divisible: boolean): FeedRow[] {
  const { asset_reserve: held, counter_reserve: xcp } = pool
  if (!(held > 0) || !(xcp > 0)) return []
  const keep = 1 - poolFeeBps(asset, 'XCP') / 10_000
  const [ask, bid] = poolOffers(asset, label, pool, divisible).length === 2 ? poolOffers(asset, label, pool, divisible) : [null, null]
  const rungs = (offer: FeedRow | null, sign: 1 | -1) => {
    let before = 0
    return !offer ? [] : STEPS.flatMap((step, i) => {
      const moved = 1 + sign * step
      // The product of the two sides stays put, so the price fixes how much of each is left.
      const total = Math.abs(held - held / Math.sqrt(moved)) / (sign < 0 ? keep : 1)
      const upTo = divisible ? total : Math.floor(total)
      const amount = upTo - before
      before = upTo
      const price = (xcp / held) * moved * (sign > 0 ? 1 / keep : keep)
      return amount > 0 ? [{ ...offer, key: `${offer.key}:${i}`, amount, paid: { amount: price * amount, asset: 'XCP' } }] : []
    })
  }
  return [...rungs(ask, 1).reverse(), ...rungs(bid, -1)]
}
