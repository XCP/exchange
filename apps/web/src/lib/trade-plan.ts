import BigNumber from 'bignumber.js'

/** What the homepage form should be set up to do when someone picks a row. */
export type TradePlan =
  /** Take the other side of an open order. */
  | { kind: 'order'; side: 'buy' | 'sell'; asset: string; label: string; quote: string; quoteLabel: string; price: string; amount: string }
  /** Buy from one particular dispenser. */
  | { kind: 'dispenser'; asset: string; label: string; address: string }
  /** Buy from whichever dispenser is cheapest. */
  | { kind: 'buy'; asset: string; label: string }
  /** Open a dispenser, to sell for bitcoin. */
  | { kind: 'vend'; asset: string; label: string }
  /** Trade a pair at the market. */
  | { kind: 'swap'; give: string; giveLabel: string; get: string; getLabel: string }

interface OrderSide { side: 'buy' | 'sell'; asset: string; label?: string; quote: string; quoteLabel?: string; amount: number; total: number }

/**
 * An order that takes the one described. Prices carry eight decimals and the
 * ratio behind an order can carry more, so round toward the maker: up when
 * buying, down when selling. Rounded the other way it would miss by a hair and
 * sit in the book. It costs nothing, since a match settles at the maker's price.
 *
 * Orders priced in bitcoin are left out: they need a second payment within
 * hours of matching, which this site does not offer.
 */
export function takeOrder(maker: OrderSide, left = maker.amount): TradePlan | undefined {
  if (maker.asset === 'BTC' || maker.quote === 'BTC' || !(maker.amount > 0) || !(maker.total > 0) || !(left > 0)) return undefined
  const buying = maker.side === 'sell'
  const price = new BigNumber(maker.total).dividedBy(maker.amount).decimalPlaces(8, buying ? BigNumber.ROUND_UP : BigNumber.ROUND_DOWN)
  if (price.isZero()) return undefined
  return {
    kind: 'order',
    side: buying ? 'buy' : 'sell',
    asset: maker.asset,
    label: maker.label ?? maker.asset,
    quote: maker.quote,
    quoteLabel: maker.quoteLabel ?? maker.quote,
    price: price.toFixed(),
    amount: new BigNumber(left).decimalPlaces(8, BigNumber.ROUND_DOWN).toFixed(),
  }
}

/** The same trade again: the pair, the same way round, at whatever the market is now. */
export function repeatTrade(t: { side: 'buy' | 'sell'; asset: string; label?: string; quote: string; quoteLabel?: string }): TradePlan | undefined {
  const asset = { name: t.asset, label: t.label ?? t.asset }
  const quote = { name: t.quote, label: t.quoteLabel ?? t.quote }
  if (quote.name === 'BTC') return t.side === 'buy' ? { kind: 'buy', asset: asset.name, label: asset.label } : undefined
  const [give, get] = t.side === 'buy' ? [quote, asset] : [asset, quote]
  return { kind: 'swap', give: give.name, giveLabel: give.label, get: get.name, getLabel: get.label }
}
