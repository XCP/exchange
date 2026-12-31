'use client'

import { useState } from 'react'
import { Fact } from '@/components/browse/page-shell'
import { PANEL } from '@/components/home/live-table'
import { useUsdPer } from '@/components/home/use-pick'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useAnalyticsCharts, useAnalyticsSummary, type Timeframe } from '@/lib/hooks/useAnalytics'
import { bundle } from '@/lib/bundle-days'

const BARS = 31
const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** How busy the market has been: what changed hands over the period, and who was there. */
export function MarketPulse({ timeframe, dispensers }: { timeframe: Timeframe; /** Bitcoin sales, rather than orders and pools. */ dispensers: boolean }) {
  const { tradeSummary: t, dispenseSummary: d } = useAnalyticsSummary(timeframe, false)
  const charts = useAnalyticsCharts(timeframe, false)
  const { money, quantity } = useDisplayPreferences()
  const usdPer = useUsdPer()
  const [at, setAt] = useState<number | null>(null)
  const unit = dispensers ? 'BTC' : 'XCP'
  const worth = (v: number) => (usdPer[unit] == null ? `${quantity(v)} ${unit}` : money(v * usdPer[unit]))
  const days = dispensers ? charts.dailyDispenseVolume : charts.dailyTradeVolume
  const bars = bundle(days, BARS)
  const top = Math.max(...bars.map((b) => b.volume), 1e-9)
  const total = (dispensers ? d?.tf_volume : t?.tf_volume) ?? null
  const shown = at == null ? null : bars[at]
  const n = (v: number | undefined) => (v == null ? '–' : v.toLocaleString('en-US'))
  return (
    <section aria-label="Market activity" className={PANEL}>
      <div className="px-2">
        <h2 className="text-xl font-semibold text-zinc-100">{dispensers ? 'Sold for bitcoin' : 'Traded for XCP'}</h2>
        <p className="mt-3 h-9 text-3xl font-semibold tabular-nums tracking-[-0.02em] text-zinc-50">{shown ? worth(shown.volume) : total == null ? '–' : worth(total)}</p>
        <p className="h-6 text-zinc-400">{shown ? (shown.from === shown.to ? day(shown.from) : `${day(shown.from)} to ${day(shown.to)}`) : total == null ? '' : `${quantity(total)} ${unit}`}</p>
        <div className="mt-3 flex h-28 items-end gap-0.5" onMouseLeave={() => setAt(null)} role="img" aria-label={`${unit} traded over the period`}>
          {bars.map((b, i) => (
            <span key={b.from} onMouseEnter={() => setAt(i)} className="flex h-full flex-1 items-end">
              <span className={`w-full rounded-t-[3px] ${at === i ? 'bg-zinc-100' : 'bg-zinc-600'}`} style={{ height: `${Math.max(2, (b.volume / top) * 100)}%` }} />
            </span>
          ))}
        </div>
        {bars.length > 1 && <p aria-hidden className="mt-1.5 flex justify-between text-sm text-zinc-500"><span>{day(bars[0].from)}</span><span>Now</span></p>}
        <dl className="mt-4 border-t border-zinc-800 pt-3">
          <Fact label={dispensers ? 'Sales' : 'Trades'}>{n(dispensers ? d?.tf_dispenses : t?.tf_trades)}</Fact>
          <Fact label={dispensers ? 'Buyers' : 'Traders'}>{n(dispensers ? d?.tf_unique_buyers : t?.tf_unique_traders)}</Fact>
          <Fact label={dispensers ? 'New dispensers' : 'New orders'}>{n(dispensers ? d?.tf_dispensers_created : t?.tf_orders)}</Fact>
          <Fact label={dispensers ? 'Tokens sold' : 'Markets with a trade'}>{n(dispensers ? d?.active_assets : t?.active_pairs)}</Fact>
        </dl>
      </div>
    </section>
  )
}
