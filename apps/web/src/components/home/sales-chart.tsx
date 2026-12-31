'use client'

import { useState } from 'react'
import { Digits, PANEL } from '@/components/home/live-table'
import { useNow } from '@/lib/hooks/useNow'
import { useSales, type SalesRange } from '@/lib/hooks/useSales'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { priceRange } from '@/lib/sales'

/** Where the dearest and cheapest stand, in percent from the top. */
const TOP = 5
const FLOOR = 95
/** Room at the sides for a whole dot, in percent. */
const SIDE = 1
/** Dates written under the chart; a phone has room for the outer two. */
const TICKS = [0, 1 / 3, 2 / 3, 1]
/** Fewer than this is a last price, which the hero already gives, and not a history. */
const FEWEST = 3

/**
 * What it has sold for, in dollars at the rate of the day. Orders are paid in XCP and dispensers in BTC, so dollars are
 * the only scale they share. Dots, not a line: most assets sell a few times a
 * year and a line would invent the months between. The scale is logarithmic,
 * since prices here span thousands.
 */
export function SalesChart({ asset }: { asset: string }) {
  const [asked, setAsked] = useState<SalesRange | null>(null)
  const { sales, range, ranges, span, isLoading } = useSales(asset, asked)
  const { money, price } = useDisplayPreferences()
  const now = useNow()
  const [pointed, setPointed] = useState<number | null>(null)
  if (!isLoading && sales.length < FEWEST) return null

  const drawn = !isLoading && sales.length >= FEWEST
  // One by one, every sale counts; summed up by day or week, a few cents at a silly price does not.
  const usd = sales.map((s) => s.usd)
  const [low, high] = !drawn ? [1, 1] : span === 'sale' ? [Math.min(...usd), Math.max(...usd)] : priceRange(sales)
  const inside = (v: number) => Math.min(high, Math.max(low, v))
  // It always runs to today: stopping at the last sale would make one from years ago look like yesterday's.
  const [from, to] = drawn ? [sales[0].time, Math.max(now, sales.at(-1)!.time)] : [0, 0]
  const x = (t: number) => SIDE + (to === from ? 0.5 : (t - from) / (to - from)) * (100 - SIDE * 2)
  const y = (v: number) => FLOOR - (high === low ? 0.5 : Math.log(inside(v) / low) / Math.log(high / low)) * (FLOOR - TOP)
  const sale = drawn ? sales[Math.min(pointed ?? sales.length - 1, sales.length - 1)] : null
  const paid = sale && price(sale.price, sale.quote)
  const date = (t: number, options: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleDateString('en-US', { ...options, month: 'short', year: 'numeric', timeZone: 'UTC' })

  function point(e: React.PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const far = (i: number) => Math.hypot((x(sales[i].time) / 100) * box.width - (e.clientX - box.left), (y(sales[i].usd) / 100) * box.height - (e.clientY - box.top))
    setPointed(sales.reduce((best, _, i) => (far(i) < far(best) ? i : best), 0))
  }

  return (
    <section aria-label="Price History" aria-busy={!drawn} className={`tabular-nums ${PANEL}`}>
      <div className="flex h-10 items-center justify-between gap-4 px-2">
        <h2 className="text-xl font-semibold text-zinc-100">Price History</h2>
        {ranges.length > 1 && (
          <div role="group" aria-label="How far back" className="flex">
            {ranges.map((id) => (
              <button key={id} type="button" aria-pressed={range === id} onClick={() => { setAsked(id); setPointed(null) }} className={`h-10 rounded-full px-4 text-sm font-semibold transition-colors ${range === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-100'}`}>{id}</button>
            ))}
          </div>
        )}
      </div>
      <p className="flex h-8 items-baseline gap-3 overflow-hidden whitespace-nowrap px-2 text-sm text-zinc-400">
        {sale && paid ? <>
          <span className="text-xl font-semibold text-zinc-50">{money(sale.usd, true)}</span>
          <span className="hidden sm:inline"><Digits>{paid.number}</Digits> {paid.unit}</span>
          <span className="ml-auto">{span === 'week' && 'Week of '}{date(sale.time, { day: 'numeric' })}{sale.count > 1 && `, ${sale.count} sales`}</span>
        </> : 'Loading sales…'}
      </p>
      <div className="mt-2 flex gap-3 px-2">
        <svg
          className="block h-40 min-w-0 flex-1 cursor-crosshair touch-pan-y overflow-visible text-green-400 sm:h-52" role="img"
          aria-label={drawn ? `Mostly sold for between ${money(low, true)} and ${money(high, true)}` : 'Loading'}
          onPointerMove={drawn ? point : undefined} onPointerDown={drawn ? point : undefined} onPointerLeave={() => setPointed(null)}
        >
          {[TOP, (TOP + FLOOR) / 2, FLOOR].map((at) => <line key={at} x1="0" x2="100%" y1={`${at}%`} y2={`${at}%`} className="stroke-zinc-800" />)}
          {drawn && <>
            {sales.map((s) => <circle key={s.key} cx={`${x(s.time)}%`} cy={`${y(s.usd)}%`} r="3.5" fill="currentColor" fillOpacity={s.usd === inside(s.usd) ? 0.5 : 0.15} />)}
            <circle cx={`${x(sale!.time)}%`} cy={`${y(sale!.usd)}%`} r="6" fill="currentColor" stroke="#18181b" strokeWidth="2" />
          </>}
        </svg>
        <div aria-hidden className="relative w-16 shrink-0 text-right text-sm text-zinc-500">
          {drawn && [[TOP, high], [(TOP + FLOOR) / 2, Math.sqrt(low * high)], [FLOOR, low]].map(([at, value]) => <span key={at} className="absolute right-0 -translate-y-1/2" style={{ top: `${at}%` }}>{money(value, true)}</span>)}
        </div>
      </div>
      <div aria-hidden className="mt-2 flex h-5 justify-between pl-2 pr-21 text-sm text-zinc-500">
        {drawn && TICKS.map((t, i) => <span key={t} className={i % 3 ? 'hidden sm:block' : ''}>{t === 1 ? 'Today' : date(from + t * (to - from), {})}</span>)}
      </div>
    </section>
  )
}
