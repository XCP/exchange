import type { MarketEntry } from '@/lib/hooks/useMarkets'

/**
 * Currencies with a tab of their own, whatever the month was like. XCP and BTC
 * are what nearly everything is priced in; PEPECASH is the clear third,
 * with over 27,000 trades priced in it by the end of 2026.
 */
const FIXED = ['XCP', 'BTC', 'PEPECASH']

/** Room for whatever people have started pricing things in lately. */
const HOT_SLOTS = 2
/** Enough to be a habit rather than an accident: several trades, in more than one market. */
const HOT_TRADES = 10
const HOT_MARKETS = 2

/**
 * The currency tabs for a month of markets: which extra currencies earned one,
 * and the markets left over for Other. Works from rows the page already has,
 * so a currency heating up costs no extra query.
 */
export function quoteTabs(markets: MarketEntry[]): { hot: string[]; other: MarketEntry[] } {
  const tally = new Map<string, { trades: number; markets: number }>()
  for (const m of markets) {
    if (FIXED.includes(m.quote_asset)) continue
    const seen = tally.get(m.quote_asset) ?? { trades: 0, markets: 0 }
    tally.set(m.quote_asset, { trades: seen.trades + (m.trade_count ?? 0), markets: seen.markets + 1 })
  }
  const hot = [...tally]
    .filter(([, t]) => t.trades >= HOT_TRADES && t.markets >= HOT_MARKETS)
    .sort(([a, x], [b, y]) => y.trades - x.trades || a.localeCompare(b))
    .slice(0, HOT_SLOTS)
    .map(([asset]) => asset)
  return { hot, other: markets.filter((m) => !FIXED.includes(m.quote_asset) && !hot.includes(m.quote_asset)) }
}
