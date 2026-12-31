import type { TradePlan } from '@/lib/trade-plan'

/** Swap at the going rate, trade against bitcoin through a dispenser, or name a price and wait. */
export type Way = 'swap' | 'btc' | 'limit'

export interface TradeLink {
  side?: 'buy' | 'sell'
  way?: Way
  /** What the asset is traded against, when that is not XCP. */
  against?: string | null
  price?: string
  amount?: string
  /** One particular dispenser, by its address. */
  seller?: string
}

/** An asset's page with the form set up a certain way, so a trade can be shared or linked to. */
export function tradeHref(asset: string, { side, way, against, price, amount, seller }: TradeLink = {}): string {
  const q = new URLSearchParams()
  if (side) q.set('side', side)
  if (way) q.set('way', way)
  if (against && against !== 'XCP') q.set('with', against)
  if (price) q.set('price', price)
  if (amount) q.set('amount', amount)
  if (seller) q.set('seller', seller)
  return `/${encodeURIComponent(asset)}${q.size ? `?${q}` : ''}`
}

/** The same address once the form has taken the trade from it. Anything else in it stays. */
export function withoutTrade(address: string): string {
  const url = new URL(address)
  for (const key of ['side', 'way', 'with', 'price', 'amount', 'seller']) url.searchParams.delete(key)
  return url.pathname + url.search + url.hash
}

/** What such a link asks the form to do, or null for a plain one. */
export function planFromLink(q: { get(name: string): string | null }, asset: string, label: string): TradePlan | null {
  const side = q.get('side') === 'sell' ? 'sell' as const : 'buy' as const
  const way = q.get('way')
  const against = q.get('with') || 'XCP'
  const seller = q.get('seller')
  // XCP is what the rest are priced in, so by itself it only trades against bitcoin.
  if (way === 'btc' || seller || (asset === 'XCP' && q.get('side') && against === 'XCP')) {
    if (side === 'sell') return { kind: 'vend', asset, label }
    return seller ? { kind: 'dispenser', asset, label, address: seller } : { kind: 'buy', asset, label }
  }
  if (against === asset) return null
  if (way === 'limit') return { kind: 'order', side, asset, label, quote: against, quoteLabel: against, price: q.get('price') ?? '', amount: q.get('amount') ?? '' }
  if (way !== 'swap') return null
  return side === 'buy'
    ? { kind: 'swap', give: against, giveLabel: against, get: asset, getLabel: label }
    : { kind: 'swap', give: asset, giveLabel: label, get: against, getLabel: against }
}
