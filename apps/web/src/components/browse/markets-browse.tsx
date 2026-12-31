'use client'

import { MarketPulse } from '@/components/browse/market-pulse'
import { MarketRows, type MarketRow } from '@/components/browse/market-rows'
import { Choices, Controls, PageShell, QUIET_BUTTON } from '@/components/browse/page-shell'
import { PANEL, TabRow } from '@/components/home/live-table'
import { useAddressQuery } from '@/lib/address-query'
import { age } from '@/lib/age'
import { TIMEFRAMES, type Timeframe } from '@/lib/hooks/useAnalytics'
import type { AssetEntry } from '@/lib/hooks/useAssets'
import type { DispenserStats } from '@/lib/hooks/useDispenserStats'
import { useHistory } from '@/lib/hooks/useHistory'
import { useNow } from '@/lib/hooks/useNow'

const TABS = [{ id: 'xcp', label: 'Orders and pools' }, { id: 'btc', label: 'Dispensers' }]
const WINDOWS = [['24h', '24 hours'], ['30d', '30 days'], ['1y', '1 year'], ['all', 'All']] as const
const SORTS = [['value', 'Most traded'], ['trades', 'Most trades'], ['last', 'Latest']] as const
type Sort = (typeof SORTS)[number][0]
type Sold = DispenserStats & { asset_longname: string | null }

/** What is trading, by asset: once for the exchange itself and once for sales through dispensers. */
export function MarketsBrowse() {
  const [query, set] = useAddressQuery()
  const btc = query.get('tab') === 'btc'
  // A day here is a handful of trades, so a month says more to start with.
  const span: Timeframe = TIMEFRAMES.find((t) => t === query.get('t')) ?? '30d'
  const sort: Sort = SORTS.find(([id]) => id === query.get('sort'))?.[0] ?? 'value'
  return (
    <PageShell title="Markets" lead="What has been trading, and what it last went for." aside={<MarketPulse timeframe={span} dispensers={btc} />}>
      <section aria-label="Markets" className={PANEL}>
        <TabRow label="Markets" tabs={TABS} value={btc ? 'btc' : 'xcp'} onChange={(id) => set({ tab: id === 'xcp' ? null : id })} />
        <Controls>
          <Choices label="Period" options={WINDOWS} value={span} onChange={(t) => set({ t: t === '30d' ? null : t })} />
          <Choices label="Order" options={SORTS} value={sort} onChange={(s) => set({ sort: s === 'value' ? null : s })} />
        </Controls>
        <div className="mt-2">{btc ? <Sales key={`${span}${sort}`} span={span} sort={sort} /> : <Trades key={`${span}${sort}`} span={span} sort={sort} />}</div>
      </section>
    </PageShell>
  )
}

function Trades({ span, sort }: { span: Timeframe; sort: Sort }) {
  const now = useNow()
  const list = useHistory<AssetEntry>(`/assets?timeframe=${span}&order=desc&sort=${{ value: 'xcp_volume', trades: 'trades', last: 'last_trade_time' }[sort]}`, 'assets')
  // Past the last one that traded in the period come twenty thousand that did not.
  const traded = list.items.filter((a) => a.trade_count > 0)
  const rows = traded.map((a): MarketRow => {
    const label = a.asset_longname ?? a.asset
    return {
      key: a.asset, href: `/${encodeURIComponent(label)}`, art: [a.asset], label,
      price: a.top_price != null && a.top_quote ? { amount: a.top_price, unit: a.top_quote } : null,
      change: span === 'all' || a.trade_count < 2 ? null : a.top_price_change,
      worth: a.xcp_volume > 0 ? { amount: a.xcp_volume, unit: 'XCP' } : null, count: a.trade_count, last: a.last_trade_time && now > 0 ? age(a.last_trade_time, now) : '',
    }
  })
  return <Listed list={list} rows={rows} more={list.older && traded.length === list.items.length} heads={{ name: 'Asset', worth: 'Traded', count: 'Trades', last: 'Last trade' }} />
}

function Sales({ span, sort }: { span: Timeframe; sort: Sort }) {
  const now = useNow()
  const of = (d: Sold) => span === 'all' ? { btc: d.total_btc_spent, count: d.total_dispense_count, change: null } : { btc: d[`volume_${span}`], count: d[`dispense_count_${span}`], change: d[`price_change_${span}`] }
  const by = { value: span === 'all' ? 'total_btc_spent' : `volume_${span}`, trades: span === 'all' ? 'total_dispense_count' : `dispense_count_${span}`, last: 'last_dispense_time' }[sort]
  const list = useHistory<Sold>(`/dispenser-stats?order=desc&sort=${by}`, 'dispenser_markets')
  const sold = list.items.filter((d) => (of(d).count ?? 0) > 0)
  const rows = sold.map((d): MarketRow => {
    const { btc, count, change } = of(d)
    const label = d.asset_longname ?? d.asset
    return {
      key: d.asset, href: `/${encodeURIComponent(label)}`, art: [d.asset], label,
      price: d.last_dispense_price ? { amount: d.last_dispense_price, unit: 'BTC' } : null, change: (count ?? 0) < 2 ? null : change,
      worth: btc ? { amount: btc, unit: 'BTC' } : null, count: count ?? 0, last: d.last_dispense_time && now > 0 ? age(d.last_dispense_time, now) : '',
    }
  })
  return <Listed list={list} rows={rows} more={list.older && sold.length === list.items.length} heads={{ name: 'Asset', worth: 'Sold', count: 'Sales', last: 'Last sale' }} />
}

function Listed({ list, rows, more, heads }: { list: { isLoading: boolean; fetching: boolean; load: () => void }; rows: MarketRow[]; more: boolean; heads: React.ComponentProps<typeof MarketRows>['heads'] }) {
  return (
    <>
      <MarketRows rows={rows} heads={heads} loading={list.isLoading} empty="Nothing traded in this period." />
      {more && <button type="button" disabled={list.fetching} onClick={list.load} className={`${QUIET_BUTTON} mt-3`}>{list.fetching ? 'Loading…' : 'Show more'}</button>}
    </>
  )
}
