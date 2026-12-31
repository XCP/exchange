import BigNumber from 'bignumber.js'
import type { Dispenser } from '@/types/trading'

export interface WallLevel {
  /** Sats per whole token. */
  price: number
  /** Tokens for sale at exactly this price. */
  amount: number
  sellers: number
  /** BTC to buy everything up to and including this level. */
  clears: number
  txHashes: string[]
}

/** Open dispensers as a wall: one level per price, cheapest first, with the running cost to clear it. */
export function sellWall(dispensers: Dispenser[], limit: number): WallLevel[] {
  const levels = new Map<string, { price: BigNumber; amount: BigNumber; txHashes: string[] }>()
  for (const d of dispensers) {
    const amount = new BigNumber(d.give_remaining_normalized)
    const price = new BigNumber(d.price_normalized).times(1e8)
    if (!amount.gt(0) || !price.gt(0)) continue
    const key = price.toFixed(4)
    const level = levels.get(key) ?? { price, amount: new BigNumber(0), txHashes: [] }
    levels.set(key, { price, amount: level.amount.plus(amount), txHashes: [...level.txHashes, d.tx_hash] })
  }
  let clears = new BigNumber(0)
  return [...levels.values()]
    .sort((a, b) => a.price.comparedTo(b.price) ?? 0)
    .slice(0, limit)
    .map((l) => {
      clears = clears.plus(l.price.times(l.amount).div(1e8))
      return { price: l.price.toNumber(), amount: l.amount.toNumber(), sellers: l.txHashes.length, clears: clears.toNumber(), txHashes: l.txHashes }
    })
}
