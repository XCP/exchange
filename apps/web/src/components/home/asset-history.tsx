'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { DotPlot, plotDate } from '@/components/home/dot-plot'
import { Digits, PANEL, TabRow } from '@/components/home/live-table'
import { activity, type ActivityDay, type Span } from '@/lib/activity'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useAssetActivity } from '@/lib/hooks/useAssetActivity'
import { RANGES, useSales, type SalesRange } from '@/lib/hooks/useSales'
import { priceRange } from '@/lib/sales'

/** Fewer sales than this is a last price, which the hero already gives, and not a history. */
const FEWEST = 3
const WHEN: Record<Span, (t: number) => string> = {
  day: (t) => plotDate(t, { day: 'numeric' }), week: (t) => `Week of ${plotDate(t, { day: 'numeric' })}`, month: (t) => plotDate(t),
}

interface PlotProps {
  asked: SalesRange | null
  /** What goes above it, given the ranges there are to choose from. */
  head: (ranges: readonly SalesRange[], range: SalesRange) => ReactNode
}

/**
 * An asset over time, two ways: what it has sold for, and how much has gone on.
 * An asset with too few sales to chart still shows its activity.
 */
export function AssetHistory({ asset }: { asset: string }) {
  const [picked, pick] = useState<string | null>(null)
  const [asked, setAsked] = useState<SalesRange | null>(null)
  const { sales, isLoading } = useSales(asset, null)
  const { days } = useAssetActivity(asset)
  const tabs = [
    ...(isLoading || sales.length >= FEWEST ? [{ id: 'price', label: 'Price History' }] : []),
    ...(days.length ? [{ id: 'activity', label: 'Activity' }] : []),
  ]
  if (!tabs.length) return null
  const { id: tab, label } = tabs.find((t) => t.id === picked) ?? tabs[0]
  const head: PlotProps['head'] = (ranges, range) => (
    <div className="flex h-11 items-center justify-between gap-4">
      <TabRow label="Over time" tabs={tabs} value={tab} onChange={pick} />
      {ranges.length > 1 && (
        <div role="group" aria-label="How far back" className="flex shrink-0">
          {ranges.map((id) => (
            <button key={id} type="button" aria-pressed={range === id} onClick={() => setAsked(id)} className={`h-10 rounded-full px-3 text-sm font-semibold transition-colors sm:px-4 ${range === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-100'}`}>{id}</button>
          ))}
        </div>
      )}
    </div>
  )
  return (
    <section aria-label={label} className={`tabular-nums ${PANEL}`}>
      {tab === 'price' ? <Prices asset={asset} asked={asked} head={head} /> : <Activity days={days} asked={asked} head={head} />}
    </section>
  )
}

/**
 * Sales in dollars at the rate of the day. Orders are paid in XCP and
 * dispensers in BTC, so dollars are the only scale they share.
 */
function Prices({ asset, asked, head }: PlotProps & { asset: string }) {
  const { sales: all, range, ranges, span, isLoading } = useSales(asset, asked)
  const { money, price } = useDisplayPreferences()
  const sales = isLoading ? [] : all
  // One by one, every sale counts; summed up by day or week, a few cents at a silly price does not.
  const usd = sales.map((s) => s.usd)
  const [low, high] = !sales.length ? [1, 1] : span === 'sale' ? [Math.min(...usd), Math.max(...usd)] : priceRange(sales)
  return (
    <>
      {head(ranges, range)}
      <DotPlot
        key={range} dots={sales.map((s) => ({ key: s.key, time: s.time, value: s.usd }))} low={low} high={high} format={(v) => money(v, true)}
        label={`Mostly sold for between ${money(low, true)} and ${money(high, true)}`}
        read={(i) => {
          const sale = sales[i]
          const paid = price(sale.price, sale.quote)
          return <>
            <span className="text-xl font-semibold text-zinc-50">{money(sale.usd, true)}</span>
            {paid && <span className="hidden sm:inline"><Digits>{paid.number}</Digits> {paid.unit}</span>}
            <span className="ml-auto">{WHEN[span === 'week' ? 'week' : 'day'](sale.time)}{sale.count > 1 && `, ${sale.count} sales`}</span>
          </>
        }}
      />
    </>
  )
}

/** Orders, trades, dispensers and transfers, all counted together. */
function Activity({ days, asked, head }: PlotProps & { days: ActivityDay[] }) {
  const [opened] = useState(() => Date.now() / 1000)
  const since = (r: SalesRange) => opened - RANGES[r] * 86_400
  // Only the ranges with something to show, and something before them to leave out.
  const ranges = (Object.keys(RANGES) as SalesRange[]).filter((r) => {
    const inside = days.filter((d) => Date.parse(d.day) / 1000 >= since(r)).length
    return r === 'All' || (inside >= FEWEST && inside < days.length)
  })
  const range = asked && ranges.includes(asked) ? asked : 'All'
  const from = since(range)
  const { span, points } = useMemo(() => activity(days, from, opened), [days, from, opened])
  const counts = points.map((p) => p.count)
  const n = (v: number) => Math.round(v).toLocaleString('en-US')
  return (
    <>
      {head(ranges, range)}
      <DotPlot
        key={range} dots={points.map((p) => ({ key: p.key, time: p.time, value: p.count }))} low={Math.min(...counts)} high={Math.max(...counts)} format={n}
        label={`Up to ${n(Math.max(...counts))} transactions a ${span}`}
        read={(i) => <>
          <span className="text-xl font-semibold text-zinc-50">{n(points[i].count)}</span>
          <span>{points[i].count === 1 ? 'transaction' : 'transactions'}</span>
          <span className="ml-auto">{WHEN[span](points[i].time)}</span>
        </>}
      />
    </>
  )
}
