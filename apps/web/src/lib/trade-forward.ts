import { tradeHref } from '@/lib/trade-link'
import { parsePairSegments } from '@/lib/trade-routes'

type Search = Record<string, string | string[] | undefined>

/**
 * Where a link to one of the old form pages goes now that every asset's own
 * page has the form. They were shared and indexed, so each still sets up the
 * trade it named; with nothing named, they lead to the first page or to XCP.
 */
export function forwardTrade(form: 'swap' | 'limit' | 'buy' | 'sell', segments: string[] | undefined, search: Search = {}): string {
  const { first: a, second: b } = parsePairSegments(segments)
  const one = (name: string) => { const v = search[name]; return Array.isArray(v) ? v[0] : v }
  if (form === 'buy') return tradeHref(a ?? 'XCP', { side: 'buy', way: 'btc', seller: one('address') })
  if (form === 'sell') return tradeHref(a ?? 'XCP', { side: 'sell', way: 'btc' })
  if (!a || (a === 'BTC' && !b)) return '/'
  if (form === 'limit') {
    const side = one('side') === 'sell' ? 'sell' : 'buy'
    if (a === 'XCP') return b && b !== 'BTC' && b !== 'XCP' ? tradeHref(b, { side: side === 'buy' ? 'sell' : 'buy', way: 'limit' }) : tradeHref('XCP', { side, way: 'btc' })
    return tradeHref(a, { side, way: 'limit', against: b, price: one('price'), amount: one('amount') })
  }
  // A swap is written give, then get. One name alone is what someone wants, unless it is the XCP they have.
  const [give, get] = b ? [a, b] : a === 'XCP' ? [a, null] : ['XCP', a]
  if (!get || give === get) return '/'
  if (give === 'BTC') return tradeHref(get, { side: 'buy', way: 'btc' })
  if (get === 'BTC') return tradeHref(give, { side: 'sell', way: 'btc' })
  return get === 'XCP' ? tradeHref(give, { side: 'sell', way: 'swap' }) : tradeHref(get, { side: 'buy', way: 'swap', against: give })
}
