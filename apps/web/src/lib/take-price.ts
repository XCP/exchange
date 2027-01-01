import BigNumber from 'bignumber.js'
import type { Order } from '@/types/trading'
import { calculateAmountPlain, assetsToTradingPair } from '@/utils/trading-pair'
import { fromBase } from '@/utils/numeric'

/** An open order seen from the taker's side: the price that reaches it, and how much it has. */
export interface Level { price: BigNumber; amount: BigNumber }

/** How far past the best price an unset one may follow an amount. A thin book's next seller can want a hundred times the last. */
const REACH = 0.1

/**
 * Open orders as prices that would really fill them, best first. A price
 * carries eight decimals and an order's ratio can carry more, so it is rounded
 * toward the maker; to the nearest, it could miss by a hair and sit in the book.
 */
export function levels(orders: Order[], side: 'buy' | 'sell'): Level[] {
  const round = side === 'buy' ? BigNumber.ROUND_UP : BigNumber.ROUND_DOWN
  return orders.flatMap((o) => {
    const [base] = assetsToTradingPair(o, true)
    const give = new BigNumber(fromBase(o.give_quantity, o.give_asset_info?.divisible))
    const get = new BigNumber(fromBase(o.get_quantity, o.get_asset_info?.divisible))
    const price = (o.give_asset === base ? get.dividedBy(give) : give.dividedBy(get)).decimalPlaces(8, round)
    const amount = new BigNumber(calculateAmountPlain(o))
    return price.isFinite() && price.gt(0) && amount.gt(0) ? [{ price, amount }] : []
  }).sort((a, b) => side === 'buy' ? a.price.comparedTo(b.price)! : b.price.comparedTo(a.price)!)
}

/** The one price that fills this much now, or as near to it as is still close to the best. */
export function priceToTake(book: Level[], side: 'buy' | 'sell', want: { amount: BigNumber.Value } | { total: BigNumber.Value }): BigNumber | null {
  if (book.length === 0) return null
  const limit = book[0].price.times(side === 'buy' ? 1 + REACH : 1 - REACH)
  let price = book[0].price
  let reached = new BigNumber(0)
  for (const level of book) {
    if (side === 'buy' ? level.price.gt(limit) : level.price.lt(limit)) break
    price = level.price
    reached = reached.plus(level.amount)
    if ('amount' in want ? reached.gte(want.amount) : reached.times(price).gte(want.total)) break
  }
  return price
}

/** How much is on offer at this price or better. */
export function onOffer(book: Level[], side: 'buy' | 'sell', price: BigNumber.Value): BigNumber {
  return book.filter((l) => side === 'buy' ? l.price.lte(price) : l.price.gte(price)).reduce((sum, l) => sum.plus(l.amount), new BigNumber(0))
}
