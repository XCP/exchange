import type { AssetTrade } from '@/lib/hooks/useAssetTrades'
import type { OhlcCandle } from '@/lib/hooks/useOhlc'

/** A sale, or everything one market sold in a day or a week, at the last price paid. */
export interface Sale {
  key: string
  time: number
  /** What one went for, in dollars at the time and as it was paid. */
  usd: number
  price: number
  quote: string
  /** How many sales it stands for. */
  count: number
}

interface Rate { day: string; xcp: number; btc: number }

const DAY = 86_400

/** Dollars per XCP or BTC on the day of a time, or the newest known for a week not over yet. Nothing else has a daily rate. */
export function rater(days: Rate[]) {
  const rates = new Map(days.map((d) => [d.day, d]))
  const newest = days.at(-1)
  return (time: number, quote: string): number | null => {
    const day = new Date(time * 1000).toISOString().slice(0, 10)
    const rate = rates.get(day) ?? (newest && day > newest.day ? newest : undefined)
    return (quote === 'XCP' ? rate?.xcp : quote === 'BTC' ? rate?.btc : null) || null
  }
}

/** Trades with a dollar value and a price of their own, oldest first, each at the rate of its own day. */
export function salesInDollars(trades: AssetTrade[], days: Rate[]): Sale[] {
  const rate = rater(days)
  return trades.flatMap((t) => {
    const each = rate(t.block_time, t.quote_asset)
    if (!each || !(t.price > 0) || (t.payment_asset_count ?? 1) > 1) return []
    return [{ key: `${t.kind}:${t.id}`, time: t.block_time, usd: t.price * each, price: t.price, quote: t.quote_asset, count: 1 }]
  }).sort((a, b) => a.time - b.time)
}

/** The same from a market's daily or weekly prices, for assets with too many sales to draw each one. */
export function candlesInDollars(series: { quote: string; candles: OhlcCandle[] }[], span: 'day' | 'week', days: Rate[]): Sale[] {
  const rate = rater(days)
  const sales = new Map<string, Sale>()
  for (const { quote, candles } of series) {
    for (const c of candles) {
      // The price is the last one of the week, so it goes by the week's last day.
      const each = rate(c.t + (span === 'week' ? 6 * DAY : 0), quote)
      if (!(c.n > 0) || !(c.c > 0) || !each) continue
      const key = `${quote}:${c.t}`
      sales.set(key, { key, time: c.t, usd: c.c * each, price: c.c, quote, count: c.n })
    }
  }
  return [...sales.values()].sort((a, b) => a.time - b.time)
}

/** Always given room: this many times dearer or cheaper than the usual. */
const ROOM = Math.log(10)

/**
 * The prices a chart should make room for. On a busy token a few sales go
 * through at a hundred times the going rate, and fitting them would flatten
 * everything else, so whatever lies far outside the middle half is left out.
 * The latest always fits.
 */
export function priceRange(sales: Sale[]): [low: number, high: number] {
  const logs = sales.map((s) => Math.log(s.usd)).sort((a, b) => a - b)
  const [quarter, most] = [logs[Math.floor(logs.length / 4)], logs[Math.floor((logs.length * 3) / 4)]]
  const room = Math.max(ROOM, 3 * (most - quarter))
  const latest = sales.at(-1)!.usd
  const usual = sales.map((s) => s.usd).filter((usd) => usd === latest || (Math.log(usd) >= quarter - room && Math.log(usd) <= most + room))
  return [Math.min(...usual), Math.max(...usual)]
}
