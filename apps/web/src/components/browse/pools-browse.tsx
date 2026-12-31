'use client'

import Link from 'next/link'
import { Launches } from '@/components/browse/launches'
import { MarketRows, type MarketRow } from '@/components/browse/market-rows'
import { Choices, Controls, Fact, MAIN_BUTTON, PageShell } from '@/components/browse/page-shell'
import { YourPools } from '@/components/browse/your-pools'
import { PANEL, TabRow } from '@/components/home/live-table'
import { useUsdPer } from '@/components/home/use-pick'
import { useAddressQuery } from '@/lib/address-query'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { usePools, type PoolSummary } from '@/lib/hooks/usePools'
import { useWallet } from '@/lib/wallet/wallet-context'

const SORTS = [['size', 'Biggest'], ['busy', 'Busiest'], ['yield', 'Best paying']] as const
type Sort = (typeof SORTS)[number][0]

const xcpIn = (p: PoolSummary) => (p.asset_a === 'XCP' ? p.reserve_a : p.asset_b === 'XCP' ? p.reserve_b : 0)
const xcpTraded = (p: PoolSummary) => (p.asset_a === 'XCP' ? p.volume_30d_a : p.asset_b === 'XCP' ? p.volume_30d_b : 0) ?? 0
/** What a year of the last thirty days' fees would come to, as a share of what is in the pool. */
const yearly = (p: PoolSummary) => p.implied_fee_apy_30d ?? 0
/** Under this a single trade can make any yield look spectacular. */
const TINY = 50
const BY: Record<Sort, (p: PoolSummary) => number> = { size: xcpIn, busy: xcpTraded, yield: (p) => (xcpIn(p) < TINY ? -1 : yearly(p)) }

/** The pools, what they pay, what is on its way to becoming one, and your own part in them. */
export function PoolsBrowse() {
  const [query, set] = useAddressQuery()
  const { status, address } = useWallet()
  const own = status === 'connected' ? address : null
  const { pools, summary, isLoading } = usePools(0, 100, 'volume_30d_value', 'desc', { status: 'active', timeframe: '30d' })
  const { money } = useDisplayPreferences()
  const usdPer = useUsdPer()
  const sort: Sort = SORTS.find(([id]) => id === query.get('sort'))?.[0] ?? 'size'
  const tabs = [{ id: 'pools', label: 'Pools' }, ...(own ? [{ id: 'yours', label: 'Yours' }] : []), { id: 'launches', label: 'Launches' }]
  const tab = tabs.find((t) => t.id === query.get('tab'))?.id ?? 'pools'
  const usd = (xcp: number) => (usdPer.XCP == null || isLoading ? '–' : money(xcp * usdPer.XCP))
  const rows = [...pools].sort((a, b) => BY[sort](b) - BY[sort](a)).map((p): MarketRow => {
    const xcp = xcpIn(p)
    return {
      key: p.lp_asset, href: `/${p.lp_asset}`, art: [p.display_base_asset ?? p.asset_a, p.display_quote_asset ?? p.asset_b],
      label: (p.display_pair ?? p.pair).replace('/', ' / '),
      price: p.display_price == null ? null : { amount: p.display_price, unit: p.display_quote_asset ?? p.asset_b },
      change: null, worth: xcp ? { amount: xcp * 2, unit: 'XCP' } : null, count: xcpTraded(p), last: `${(yearly(p) * 100).toFixed(1)}%`,
    }
  })
  return (
    <PageShell
      title="Pools"
      lead="Trade against a pool at any hour, or put your own tokens in and earn from everyone who does."
      action={<Link href="/liquidity/deposit" className={MAIN_BUTTON}>Add liquidity</Link>}
      aside={
        <section aria-label="All pools" className={PANEL}>
          <div className="px-2">
            <h2 className="text-xl font-semibold text-zinc-100">In all pools</h2>
            <p className="mt-3 text-3xl font-semibold tabular-nums tracking-[-0.02em] text-zinc-50">{usd(summary.xcp_liquidity * 2)}</p>
            <dl className="mt-3 border-t border-zinc-800 pt-3">
              <Fact label="Traded in 30 days">{usd(summary.tf_volume_xcp)}</Fact>
              <Fact label="Trades">{isLoading ? '–' : summary.tf_trades.toLocaleString('en-US')}</Fact>
              <Fact label="Pools">{isLoading ? '–' : summary.active_pools}</Fact>
            </dl>
            <p className="mt-3 border-t border-zinc-800 pt-4 text-pretty text-zinc-400">Every trade pays a fee, 0.5% with XCP on one side and 1% without, and it stays in the pool. What you own a share of grows with it. If the two prices drift apart you can end up with less than if you had held on to both.</p>
          </div>
        </section>
      }
    >
      <section aria-label="Pools" className={PANEL}>
        <TabRow label="Pools" tabs={tabs} value={tab} onChange={(id) => set({ tab: id === 'pools' ? null : id })} />
        {tab === 'pools' && <Controls><Choices label="Order" options={SORTS} value={sort} onChange={(s) => set({ sort: s === 'size' ? null : s })} /></Controls>}
        <div className="mt-2">
          {tab === 'launches' ? <Launches /> : tab === 'yours' && own ? <YourPools address={own} />
            : <MarketRows pools rows={rows} heads={{ name: 'Pool', worth: 'In the pool', count: 'Traded, 30d', last: 'Pays a year' }} loading={isLoading} empty="No pools to show right now." />}
        </div>
      </section>
    </PageShell>
  )
}
