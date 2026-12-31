'use client'

import { useMemo, useState } from 'react'
import { Digits, PANEL } from '@/components/home/live-table'
import { useAssetTrades } from '@/lib/hooks/useAssetTrades'
import { usePriceHistory } from '@/lib/hooks/usePriceHistory'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { salesInDollars } from '@/lib/sales'

/** Room left at the edges for a whole dot, in percent. */
const PAD = 3
/** Dates written under the chart; a phone has room for the outer two. */
const TICKS = [0, 1 / 3, 2 / 3, 1]
/** The most the server sends at once. */
const MOST = 200

/**
 * Every sale as a dot, in dollars at the rate of the day. Orders are paid in
 * XCP and dispensers in BTC, so dollars are the only scale they share. Dots,
 * not a line: most assets sell a few times a year and a line would invent the
 * months between. The scale is logarithmic, since prices here span thousands.
 */
export function SalesChart({ asset }: { asset: string }) {
  const { trades, isLoading } = useAssetTrades(asset, 'all', MOST)
  const { rows } = usePriceHistory(true)
  const { money, price } = useDisplayPreferences()
  const sales = useMemo(() => salesInDollars(trades, rows), [trades, rows])
  const [pointed, setPointed] = useState<number | null>(null)
  if (sales.length === 0) {
    return (
      <section aria-label="Sales" className={PANEL}>
        <h2 className="px-2 text-xl font-semibold text-zinc-100">Sales</h2>
        <p className="px-2 py-6 text-zinc-400">{isLoading || (trades.length > 0 && rows.length === 0) ? 'Loading sales…' : 'No sales in XCP or BTC yet.'}</p>
      </section>
    )
  }
  const usd = sales.map((s) => s.usd)
  const [low, high] = [Math.min(...usd), Math.max(...usd)]
  const [from, to] = [sales[0].time, sales.at(-1)!.time]
  const x = (t: number) => PAD + (to === from ? 0.5 : (t - from) / (to - from)) * (100 - PAD * 2)
  const y = (v: number) => 100 - PAD - (high === low ? 0.5 : Math.log(v / low) / Math.log(high / low)) * (100 - PAD * 2)
  const sale = sales[pointed ?? sales.length - 1]
  const paid = price(sale.price, sale.quote)
  const month = (t: number) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

  function point(e: React.PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const far = (i: number) => Math.hypot((x(sales[i].time) / 100) * box.width - (e.clientX - box.left), (y(sales[i].usd) / 100) * box.height - (e.clientY - box.top))
    setPointed(sales.reduce((best, _, i) => (far(i) < far(best) ? i : best), 0))
  }

  return (
    <section aria-label="Sales" className={`tabular-nums ${PANEL}`}>
      <div className="flex items-baseline justify-between px-2">
        <h2 className="text-xl font-semibold text-zinc-100">Sales</h2>
        <span className="text-sm text-zinc-500">{sales.length} {trades.length >= MOST ? 'latest ' : ''}in XCP or BTC<span className="hidden sm:inline">, {money(low, true)} to {money(high, true)}</span></span>
      </div>
      <p className="mt-3 flex items-baseline justify-between gap-3 whitespace-nowrap px-2">
        <span className="text-2xl font-semibold tracking-[-0.02em] text-zinc-50">{money(sale.usd, true)}</span>
        <span className="text-sm text-zinc-400">{day(sale.time)}</span>
      </p>
      <p className="px-2 text-sm text-zinc-400"><Digits>{paid.number}</Digits> {paid.unit}{pointed == null && ', the latest'}</p>
      <svg
        className="mt-3 block h-40 w-full cursor-crosshair overflow-visible sm:h-56 touch-pan-y text-green-400" role="img"
        aria-label={`${sales.length} sales between ${money(low, true)} and ${money(high, true)}`}
        onPointerMove={point} onPointerDown={point} onPointerLeave={() => setPointed(null)}
      >
        {sales.map((s, i) => <circle key={s.key} cx={`${x(s.time)}%`} cy={`${y(s.usd)}%`} r="3.5" fill="currentColor" fillOpacity={i === (pointed ?? sales.length - 1) ? 0 : 0.45} />)}
        <circle cx={`${x(sale.time)}%`} cy={`${y(sale.usd)}%`} r="6" fill="currentColor" stroke="#18181b" strokeWidth="2" />
      </svg>
      <div aria-hidden className="mt-1 flex justify-between px-2 text-sm text-zinc-500">
        {TICKS.map((t, i) => <span key={t} className={i % 3 ? 'hidden sm:block' : ''}>{month(from + t * (to - from))}</span>)}
      </div>
    </section>
  )
}
