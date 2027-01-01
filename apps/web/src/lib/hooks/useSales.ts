import { useMemo, useState } from 'react'
import { dexUrl } from '@/lib/api/client'
import { useDexSWR } from '@/lib/api/use-dex-swr'
import { useAssetTrades } from '@/lib/hooks/useAssetTrades'
import type { OhlcCandle } from '@/lib/hooks/useOhlc'
import { usePriceHistory } from '@/lib/hooks/usePriceHistory'
import { candlesInDollars, salesInDollars, type Sale } from '@/lib/sales'

/** How far back, in days. Everything is no limit at all. */
export const RANGES = { '90D': 90, '1Y': 365, All: Infinity } as const
export type SalesRange = keyof typeof RANGES

/** The most single trades the server sends at once. */
const MOST = 200
/** Weekly prices come 500 at a time, so the years before this take a second request. The two overlap. */
const EARLIER = Date.UTC(2020, 0, 1) / 1000
/** Fewer than this in a stretch and it says nothing by itself. */
const FEWEST = 3

function useCandles(pair: string | null, query: string) {
  const all = pair?.endsWith('_BTC') ? '&venue=all' : ''
  const { data, isLoading } = useDexSWR<{ candles: OhlcCandle[] }>(pair ? dexUrl(`/ohlc/${encodeURIComponent(pair)}?${query}${all}`) : null, { revalidateOnFocus: false })
  return { candles: data?.candles, isLoading }
}

/**
 * An asset's sales in XCP and BTC, in dollars of the time. One by one when there
 * are few enough to fetch them all; when there are thousands, by day, or by
 * week for anything longer than a year.
 */
export function useSales(asset: string, asked: SalesRange | null) {
  const { trades, isLoading } = useAssetTrades(asset, 'all', MOST)
  const { rows } = usePriceHistory(true)
  const busy = trades.length >= MOST
  const xcp = busy && asset !== 'XCP' ? `${asset}_XCP` : null
  const btc = busy ? `${asset}_BTC` : null
  const daily = [useCandles(xcp, 'interval=1d&limit=366'), useCandles(btc, 'interval=1d&limit=366')]

  const single = useMemo(() => (busy ? [] : salesInDollars(trades, rows)), [busy, trades, rows])
  const [now] = useState(() => Date.now() / 1000)
  const since = (range: SalesRange) => now - RANGES[range] * 86_400
  const loadingDays = busy && daily.some((d) => d.isLoading)
  // Quiet days carry the last price on, so a list reaching back the whole year had a sale before it.
  const older = daily.some((d) => (d.candles?.[0]?.t ?? now) < since('1Y') + 2 * 86_400)
  const recent = busy ? candlesInDollars([{ quote: 'XCP', candles: daily[0].candles ?? [] }, { quote: 'BTC', candles: daily[1].candles ?? [] }], 'day', rows) : single

  // Only the stretches with something to show, and something before them to leave out.
  const ranges = (Object.keys(RANGES) as SalesRange[]).filter((r) => {
    const inside = recent.filter((s) => s.time >= since(r)).length
    return r === 'All' || (inside >= FEWEST && (older || inside < recent.length))
  })
  const usual: SalesRange = busy && ranges.includes('1Y') ? '1Y' : 'All'
  const range = asked && ranges.includes(asked) ? asked : usual

  const weekly = busy && older && !loadingDays && range === 'All'
  const weeks = [
    useCandles(weekly ? xcp : null, 'interval=1w&limit=500'), useCandles(weekly ? btc : null, 'interval=1w&limit=500'),
    useCandles(weekly ? xcp : null, `interval=1w&limit=500&to=${EARLIER}`), useCandles(weekly ? btc : null, `interval=1w&limit=500&to=${EARLIER}`),
  ]
  const sales: Sale[] = weekly
    ? candlesInDollars(weeks.map((w, i) => ({ quote: i % 2 ? 'BTC' : 'XCP', candles: w.candles ?? [] })), 'week', rows)
    : recent.filter((s) => s.time >= since(range))
  return {
    sales,
    range,
    /** The ranges worth offering; just the one when they would all look the same. */
    ranges,
    /** What each point covers. */
    span: weekly ? 'week' : busy ? 'day' : 'sale',
    isLoading: isLoading || loadingDays || weeks.some((w) => w.isLoading) || (trades.length > 0 && rows.length === 0),
  } as const
}
