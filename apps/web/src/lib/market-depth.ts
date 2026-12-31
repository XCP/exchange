import type { FeedRow } from '@/lib/live-feed'
import { poolFeeBps } from '@/utils/pool-fee'

export interface DepthPoint {
  /** How far from the pool's price this is: 0.1 is ten percent dearer, -0.1 ten percent cheaper. */
  move: number
  /** The price there, in XCP. */
  price: number
  /** What gets traded on the way there, and the XCP that changes hands for it. */
  amount: number
  xcp: number
}

/**
 * What it takes to bring an asset's price somewhere: everything the pool and
 * the open XCP orders would trade before anyone could buy no cheaper, or sell
 * no dearer, than that. A pool never runs out, it only gets dearer, so this and
 * not its balance is how much there is to trade.
 */
export function depthAt(asset: string, pool: { asset_reserve: number; counter_reserve: number }, orders: FeedRow[], move: number): DepthPoint {
  const { asset_reserve: held, counter_reserve: xcp } = pool
  const keep = 1 - poolFeeBps(asset, 'XCP') / 10_000
  const spot = xcp / held
  const price = spot * (1 + move)
  const buying = move > 0
  // The fee stands between the pool's price and what anyone gets, so the first of the way costs nothing.
  const root = Math.sqrt(Math.max(1, buying ? (price * keep) / spot : (spot * keep) / price))
  let amount = buying ? held - held / root : (held * (root - 1)) / keep
  let total = buying ? (xcp * (root - 1)) / keep : xcp - xcp / root
  for (const r of orders) {
    if (r.pending || r.tone !== (buying ? 'sell' : 'buy') || r.paid?.asset !== 'XCP' || !r.amount) continue
    const each = r.paid.amount / r.amount
    if (buying ? each > price : each < price) continue
    amount += r.amount
    total += r.paid.amount
  }
  return { move, price, amount, xcp: total }
}
