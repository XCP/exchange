import { poolFeeBps } from '@/utils/pool-fee'

interface Bid { price: number; amount: number }
interface Pool { asset_reserve: number; counter_reserve: number }

/**
 * What an amount of something would fetch this minute, in XCP: the best offers
 * first, and a pool for as much as it pays better than the next of them. Only
 * what buyers have really put up counts, so a big holding of something thinly
 * wanted comes to what those few would pay, and not to its last price times all.
 */
export function sellNow(asset: string, amount: number, bids: Bid[], pool: Pool | null, whole: boolean): number {
  const keep = 1 - poolFeeBps(asset, 'XCP') / 10_000
  const held = pool?.asset_reserve ?? 0
  const xcp = pool?.counter_reserve ?? 0
  const live = held > 0 && xcp > 0
  /** How much the pool takes in all before its price falls to this. */
  const poolTakes = (price: number) => {
    if (!live) return 0
    const q = price > 0 ? Math.max(0, (Math.sqrt((xcp * held * keep) / price) - held) / keep) : Infinity
    return whole ? Math.floor(q) : q
  }
  let left = amount
  let pooled = 0
  let got = 0
  for (const bid of [...bids, { price: 0, amount: 0 }].sort((a, b) => b.price - a.price)) {
    const more = Math.min(left, Math.max(0, poolTakes(bid.price) - pooled))
    pooled += more
    left -= more
    const taken = Math.min(left, bid.amount)
    got += taken * bid.price
    left -= taken
    if (left <= 0) break
  }
  return got + (live ? (xcp * pooled * keep) / (held + pooled * keep) : 0)
}
