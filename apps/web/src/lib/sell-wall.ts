import BigNumber from 'bignumber.js'
import type { Dispenser } from '@/types/trading'

export interface WallLevel {
  /** BTC per whole token. */
  price: number
  /** Tokens for sale at exactly this price. */
  amount: number
  /** Tokens for sale at this price or less. */
  upTo: number
  /** BTC to buy all of those. */
  clears: number
  txHashes: string[]
  /** The address selling the most at this price. */
  seller: string
}

/** How far up the wall goes: every seller below twice the cheapest price. */
export const REACH = 2

/** Open dispensers as a wall: one level per price, cheapest first, running totals to clear each. */
export function sellWall(dispensers: Dispenser[]): WallLevel[] {
  const levels = new Map<string, { price: BigNumber; amount: BigNumber; cost: BigNumber; txHashes: string[]; seller: string; most: BigNumber }>()
  for (const d of dispensers) {
    const amount = new BigNumber(d.give_remaining_normalized)
    // Two sellers a fraction of a sat apart are one price to a reader; what each charges still counts exactly.
    const exact = new BigNumber(d.price_normalized)
    const rounded = exact.decimalPlaces(8)
    const price = rounded.isZero() ? exact : rounded
    if (!amount.gt(0) || !price.gt(0)) continue
    const key = price.toFixed(12)
    const level = levels.get(key)
    if (level) {
      level.amount = level.amount.plus(amount)
      level.cost = level.cost.plus(exact.times(amount))
      level.txHashes.push(d.tx_hash)
      if (amount.gt(level.most)) Object.assign(level, { seller: d.source, most: amount })
    } else levels.set(key, { price, amount, cost: exact.times(amount), txHashes: [d.tx_hash], seller: d.source, most: amount })
  }
  const sorted = [...levels.values()].sort((a, b) => a.price.comparedTo(b.price) ?? 0)
  let upTo = new BigNumber(0)
  let clears = new BigNumber(0)
  return sorted
    .filter((l) => l.price.lte(sorted[0].price.times(REACH)))
    .map((l) => {
      upTo = upTo.plus(l.amount)
      clears = clears.plus(l.cost)
      return { price: l.price.toNumber(), amount: l.amount.toNumber(), upTo: upTo.toNumber(), clears: clears.toNumber(), txHashes: l.txHashes, seller: l.seller }
    })
}
