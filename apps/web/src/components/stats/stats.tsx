'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { AddressLink } from '@/components/address-link'
import { Choices, PageShell } from '@/components/browse/page-shell'
import { AssetArt, Change, Digits, PANEL, TabRow } from '@/components/home/live-table'
import { Empty, useStretch, Waiting } from '@/components/list-parts'
import { VolumeChart } from '@/components/stats/volume-chart'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useAnalyticsCharts, useAnalyticsSummary, useAnalyticsTraders } from '@/lib/hooks/useAnalytics'
import { useTags } from '@/lib/hooks/useTags'
import { usePageState } from '@/lib/page-state'
import { formatAddress } from '@/utils/format-address'

const PLACES = [['dex', 'DEX'], ['dispensers', 'Dispensers']] as const
const SPANS = [['30d', '30D'], ['1y', '1Y'], ['all', 'All']] as const
const TABS = [{ id: 'assets', label: 'Top assets' }, { id: 'collections', label: 'Top collections' }]
const ROWS = 10
const PEOPLE = 13

interface Row { key: string; href: string; art: string; label: string; price: { amount: number; unit: string } | null; change: number | null; volume: number; count: number }

/** How much trades, what trades most, and who trades it. */
export function Stats() {
  const [view, set] = usePageState()
  const { quantity } = useDisplayPreferences()
  const place = PLACES.find(([id]) => id === view.place)?.[0] ?? 'dex'
  const span = SPANS.find(([id]) => id === view.span)?.[0] ?? '1y'
  const tab = TABS.find((t) => t.id === view.tab)?.id ?? 'assets'
  /** Wash trading and spam dwarf everything else when they are counted. */
  const everything = view.all === '1'
  const dex = place === 'dex'
  const unit = dex ? 'XCP' : 'BTC'
  const summary = useAnalyticsSummary(span, everything)
  const charts = useAnalyticsCharts(span, everything)
  const icons = new Map(useTags().map((t) => [t.slug, t.icon_asset ?? '']))
  const { tradeSummary: t, dispenseSummary: d } = summary
  const days = dex ? charts.dailyTradeVolume.map((v) => ({ ...v, count: v.trades })) : charts.dailyDispenseVolume.map((v) => ({ ...v, count: v.dispenses }))
  const whole = (n: number | undefined) => (n == null ? '–' : n.toLocaleString('en-US'))
  const facts: [string, string][] = dex
    ? [['Traded', t ? `${quantity(t.tf_volume)} XCP` : '–'], ['Trades', whole(t?.tf_trades)], ['Traders', whole(t?.tf_unique_traders)], ['Markets', whole(t?.active_pairs)]]
    : [['Sold', d ? `${quantity(d.tf_volume)} BTC` : '–'], ['Sales', whole(d?.tf_dispenses)], ['Buyers', whole(d?.tf_unique_buyers)], ['Assets', whole(d?.active_assets)]]
  // Nought is what the index answers when it has no earlier price to go by.
  const change = (c: number) => (span === 'all' || c === 0 ? null : c)
  const assets: Row[] = dex
    ? summary.topPairs.map((p) => ({ key: p.pair, href: `/${encodeURIComponent(p.base_asset_longname ?? p.base_asset)}`, art: p.base_asset, label: p.base_asset_longname ?? p.base_asset, price: p.last_price == null ? null : { amount: p.last_price, unit: p.quote_asset }, change: change(p.price_change), volume: p.volume, count: p.trade_count }))
    : summary.topDispensers.map((p) => ({ key: p.asset, href: `/${encodeURIComponent(p.asset_longname ?? p.asset)}`, art: p.asset, label: p.asset_longname ?? p.asset, price: p.last_dispense_price == null ? null : { amount: p.last_dispense_price, unit: 'BTC' }, change: change(p.price_change), volume: p.volume, count: p.dispense_count }))
  const sets: Row[] = (dex ? summary.topTradedCollections.map((c) => ({ ...c, count: c.trade_count })) : summary.topDispensedCollections.map((c) => ({ ...c, count: c.dispense_count })))
    .map((c) => ({ key: c.slug, href: `/explore/${dex ? 'orders' : 'dispensers'}/${c.slug}`, art: icons.get(c.slug) ?? '', label: c.name, price: null, change: null, volume: c.volume, count: c.count }))
  return (
    <PageShell
      title="Stats"
      lead="What has traded on Counterparty since 2014."
      action={
        <div className="flex flex-wrap items-center gap-2 *:data-choices:bg-zinc-900 max-sm:-mx-2">
          <button type="button" role="switch" aria-checked={!everything} onClick={() => set({ all: everything ? null : '1' })} className="flex h-11 items-center gap-3 rounded-full px-2 text-zinc-400 transition-colors hover:text-zinc-100 max-sm:order-last sm:mr-3">
            Hide low quality
            <span aria-hidden className={`flex h-6 w-10 rounded-full p-0.5 transition-colors ${everything ? 'bg-zinc-700' : 'bg-green-500'}`}><span className={`size-5 rounded-full bg-white transition-transform ${everything ? '' : 'translate-x-4'}`} /></span>
          </button>
          <Choices label="Where" options={PLACES} value={place} onChange={(v) => set({ place: v === 'dex' ? null : v })} />
          <Choices label="Period" options={SPANS} value={span} onChange={(v) => set({ span: v === '1y' ? null : v })} />
        </div>
      }
      aside={<People place={place} span={span} everything={everything} unit={unit} />}
    >
      <section aria-label="Volume" className={PANEL}>
        <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-4 px-2 tabular-nums sm:grid-cols-4">
          {facts.map(([label, value]) => <div key={label}><dt className="text-sm text-zinc-400">{label}</dt><dd className="mt-0.5 truncate text-2xl font-semibold tracking-[-0.02em] text-zinc-50">{value}</dd></div>)}
        </dl>
        {charts.error && !days.length ? <Empty>Could not load volume</Empty> : <VolumeChart days={days} span={span} unit={unit} noun={dex ? 'trades' : 'sales'} loading={charts.isLoading} />}
      </section>
      <section aria-label="Top lists" className={PANEL}>
        <TabRow label="Top lists" tabs={TABS} value={tab} onChange={(id) => set({ tab: id === 'assets' ? null : id })} />
        <TopRows key={`${place}:${tab}`} rows={tab === 'assets' ? assets : sets} unit={unit} plain={tab === 'collections'} many={dex ? 'Trades' : 'Sales'} loading={summary.isLoading} failed={summary.error != null} />
      </section>
    </PageShell>
  )
}

function TopRows({ rows, unit, plain, many, loading, failed }: { rows: Row[]; unit: string; /** Without a price of their own. */ plain: boolean; many: string; loading: boolean; failed: boolean }) {
  const { price, quantity } = useDisplayPreferences()
  const [shown, more] = useStretch(rows, ROWS)
  if (!rows.length) return loading ? <Waiting rows={ROWS} /> : <Empty>{failed ? 'Could not load this list' : 'Nothing traded'}</Empty>
  return (
    <div className={`tabular-nums transition-opacity ${loading ? 'opacity-50' : ''}`}>
      <div className="hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 lg:flex">
        <span className="w-6">#</span><span className="flex-1">{plain ? 'Collection' : 'Asset'}</span>{!plain && <><span className="w-44 text-right">Last price</span><span className="w-20 text-right">Change</span></>}<span className="w-32 text-right">Volume</span><span className="w-16 text-right">{many}</span>
      </div>
      <ol>
        {shown.map((r, i) => {
          const last = r.price && price(r.price.amount, r.price.unit)
          return (
            <li key={r.key} className="relative flex h-15 items-center gap-3 rounded-xl px-2 transition-colors hover:bg-zinc-800/60 lg:gap-4">
              <span className="w-5 shrink-0 text-zinc-500 lg:w-6">{i + 1}</span>
              <AssetArt asset={r.art} className="size-9 rounded-lg" size={36} />
              <Link href={r.href} className="min-w-0 flex-1 truncate font-medium text-zinc-100"><span aria-hidden className="absolute inset-0" />{r.label}</Link>
              {!plain && <><span className="hidden w-44 truncate text-right text-zinc-100 lg:block">{last ? <><Digits>{last.number}</Digits> <span className="text-zinc-500">{last.unit}</span></> : '–'}</span><span className="hidden w-20 justify-end lg:flex"><Change value={r.change} /></span></>}
              <span className="text-right text-zinc-100 lg:w-32">{quantity(r.volume)} <span className="text-zinc-500">{unit}</span></span>
              <span className="hidden w-16 text-right text-zinc-400 sm:block">{r.count.toLocaleString('en-US')}</span>
            </li>
          )
        })}
      </ol>
      {more}
    </div>
  )
}

/** Who trades most, each leading to what they have. */
function People({ place, span, everything, unit }: { place: 'dex' | 'dispensers'; span: '30d' | '1y' | 'all'; everything: boolean; unit: string }) {
  const [view, set] = usePageState()
  const { quantity } = useDisplayPreferences()
  const { topMakers, topTakers, topBtcBuyers, topBtcSellers, isLoading, error } = useAnalyticsTraders(span, everything)
  const second = view.who === '2'
  const people = place === 'dex' ? (second ? topMakers : topTakers) : second ? topBtcSellers : topBtcBuyers
  const sides: [string, string][] = place === 'dex' ? [['1', 'Takers'], ['2', 'Makers']] : [['1', 'Buyers'], ['2', 'Sellers']]
  const [shown, more] = useStretch(people, PEOPLE)
  const head: ReactNode = (
    <div className="flex h-11 items-center justify-between pl-2">
      <h2 className="text-xl font-semibold text-zinc-100">Traders</h2>
      <Choices label="Side" options={sides} value={second ? '2' : '1'} onChange={(v) => set({ who: v === '1' ? null : v })} />
    </div>
  )
  return (
    <section aria-label="Traders" className={`tabular-nums ${PANEL}`}>
      {head}
      {!people.length ? (isLoading ? <div className="h-[35rem]" aria-busy /> : <Empty>{error ? 'Could not load traders' : 'Nobody traded'}</Empty>) : (
        <>
          <div aria-hidden className="mt-3 flex h-8 items-center px-2 text-sm text-zinc-500"><span className="w-7">#</span><span className="flex-1">Address</span><span className="text-right">Volume</span></div>
          <ol className={`transition-opacity ${isLoading ? 'opacity-50' : ''}`}>
            {shown.map((p, i) => (
              <li key={p.address}>
                <AddressLink address={p.address} className="flex h-10 items-center rounded-xl px-2 transition-colors hover:bg-zinc-800/60">
                  <span className="w-7 text-zinc-500">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-zinc-300">{formatAddress(p.address)}</span>
                  <span className="text-zinc-100">{quantity(p.volume)} <span className="text-zinc-500">{unit}</span></span>
                </AddressLink>
              </li>
            ))}
          </ol>
          {more}
        </>
      )}
    </section>
  )
}
