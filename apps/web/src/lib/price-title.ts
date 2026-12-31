type Coin = 'BTC' | 'XCP' | 'RATIO'

export const priceHeading = (coin: Coin) => (coin === 'RATIO' ? 'XCP to BTC price' : `${coin} price`)

/** The browser and search title: what people type to find this page, with its answer: dollars for a coin, satoshis for one against the other. */
export function priceTitle(coin: Coin, price: number | null | undefined): string {
  if (price == null || !(price > 0)) return `${priceHeading(coin)} today`
  const shown = coin === 'RATIO'
    ? `${Math.round(price).toLocaleString('en-US')} sats`
    : `$${price.toLocaleString('en-US', price < 1000 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`
  return `${priceHeading(coin)} today: ${shown}`
}
