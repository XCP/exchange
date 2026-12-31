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
}

/** How far up the wall goes: every seller below twice the cheapest price. */
export const REACH = 2

/** Open dispensers as a wall: one level per price, cheapest first, running totals to clear each. */
export function sellWall(dispensers: Dispenser[]): WallLevel[] {
  const levels = new Map<string, { price: BigNumber; amount: BigNumber; txHashes: string[] }>()
  for (const d of dispensers) {
    const amount = new BigNumber(d.give_remaining_normalized)
    const price = new BigNumber(d.price_normalized)
    if (!amount.gt(0) || !price.gt(0)) continue
    const key = price.toFixed(12)
    const level = levels.get(key)
    if (level) {
      level.amount = level.amount.plus(amount)
      level.txHashes.push(d.tx_hash)
    } else levels.set(key, { price, amount, txHashes: [d.tx_hash] })
  }
  const sorted = [...levels.values()].sort((a, b) => a.price.comparedTo(b.price) ?? 0)
  let upTo = new BigNumber(0)
  let clears = new BigNumber(0)
  return sorted
    .filter((l) => l.price.lte(sorted[0].price.times(REACH)))
    .map((l) => {
      upTo = upTo.plus(l.amount)
      clears = clears.plus(l.price.times(l.amount))
      return { price: l.price.toNumber(), amount: l.amount.toNumber(), upTo: upTo.toNumber(), clears: clears.toNumber(), txHashes: l.txHashes }
    })
}
