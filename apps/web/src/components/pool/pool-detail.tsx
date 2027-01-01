'use client'

import { AddressLink } from '@/components/address-link'
import { useState } from 'react'
import Link from 'next/link'
import { Fact, PageShell } from '@/components/browse/page-shell'
import { FormSettings, PoolSlippageSetting } from '@/components/form-settings'
import { AssetArt, PANEL, PoolTape, TabRow } from '@/components/home/live-table'
import { Empty, useStretch } from '@/components/list-parts'
import { useUsdPer } from '@/components/home/use-pick'
import { PoolCharts } from '@/components/pool/pool-charts'
import { PoolManagePanel } from '@/components/pool/pool-manage-panel'
import { FormNotice } from '@/components/ui/form-notice'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { age } from '@/lib/age'
import { useNow } from '@/lib/hooks/useNow'
import { useFormSettings } from '@/lib/hooks/useFormSettings'
import { usePool, usePools, usePoolAddressPosition, type PoolAddressPosition, type PoolDeposit, type PoolHolder, type PoolWithdrawal, type PoolSummary } from '@/lib/hooks/usePools'
import { tradeHref } from '@/lib/trade-link'
import { useWallet } from '@/lib/wallet/wallet-context'
import { poolFeeBps, poolFeeLabel } from '@/utils/pool-fee'

const TABS = [{ id: 'matches', label: 'Matches' }, { id: 'deposits', label: 'Deposits' }, { id: 'withdrawals', label: 'Withdrawals' }, { id: 'holders', label: 'Holders' }]

/** One pool: its price and size over time, the form to join it, and what has happened in it. */
export default function PoolDetailPage({ lpAsset: asked }: { lpAsset: string }) {
  const lpAsset = asked.toUpperCase()
  const { pool, totalLpSupplyRaw, holders, deposits, withdrawals, isLoading, error } = usePool(lpAsset, 100)
  const { status: walletStatus, address } = useWallet()
  const { position } = usePoolAddressPosition(lpAsset, address)
  const { poolSlippage, setPoolSlippage } = useFormSettings()
  const { quantity, money } = useDisplayPreferences()
  // What has been traded is only worked out for the list of pools, not for one asked for alone.
  const { pools } = usePools(0, 100, 'volume_30d_value', 'desc', { status: 'active', timeframe: '30d' })
  const usdPer = useUsdPer()
  const [tab, setTab] = useState('matches')

  if (!pool) {
    return (
      <PageShell title="Pool">
        <p className="px-2 text-zinc-400">{isLoading ? 'Loading…' : error ? 'Could not load this pool just now.' : 'There is no pool here.'} <Link href="/explore/pools" className="text-zinc-100 underline underline-offset-4">All pools</Link></p>
      </PageShell>
    )
  }

  const base = pool.display_base_asset ?? pool.asset_a
  const quote = pool.display_quote_asset ?? pool.asset_b
  const reserveBase = pool.display_base_reserve ?? pool.reserve_a
  const reserveQuote = pool.display_quote_reserve ?? pool.reserve_b
  const rate = usdPer[quote]
  // A pool holds equal worth of both, so it is all worth twice either side.
  const worth = (amount: number) => (rate == null ? `${quantity(amount)} ${quote}` : money(amount * rate))
  const inQuote = (inBase = 0, own = 0) => inBase * (reserveBase > 0 ? reserveQuote / reserveBase : 0) + own
  const traded = pools.find((p) => p.lp_asset === lpAsset)?.display_volume_30d_quote
  const slug = pool.display_pair_slug ?? `${base}_${quote}`

  return (
    <main className="mx-auto min-h-dvh max-w-7xl px-4 pb-24 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 px-2 pb-6 pt-8 sm:pt-12">
        <div className="flex items-center gap-4">
          <span className="flex">{[base, quote].map((a, i) => <AssetArt key={a} asset={a} size={56} className={`size-14 rounded-full ring-4 ring-zinc-950 ${i ? '-ml-4' : ''}`} />)}</span>
          <div>
            <h1 className="text-3xl font-semibold tracking-[-0.03em] text-zinc-50 sm:text-4xl">{base} / {quote}</h1>
            <p className="mt-1 text-lg text-zinc-400">Pool, {poolFeeLabel(pool.asset_a, pool.asset_b)} fee per trade</p>
          </div>
        </div>
        <Link href={tradeHref(base, { side: 'buy', way: 'swap', against: quote })} className="flex h-12 items-center rounded-full bg-zinc-100 px-6 font-semibold text-zinc-950 transition-colors hover:bg-white">Trade {base}</Link>
      </header>

      {pool.restart_count > 0 && <div className="mb-4"><FormNotice tone="warn">Everyone took their share out of this pool once, and it was started again. Figures from before then may not add up with those after.</FormNotice></div>}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-4">
          <PoolCharts pairSlug={slug} lpAsset={lpAsset} baseAsset={base} quoteAsset={quote} reserveBase={reserveBase} reserveQuote={reserveQuote} feeBps={poolFeeBps(pool.asset_a, pool.asset_b)} />
          <section aria-label="Activity in this pool" className={PANEL}>
            <TabRow label="Pool" tabs={TABS} value={tab} onChange={setTab} />
            <div className="mt-2">
              {tab === 'matches' && <PoolTape asset={base} lpAsset={lpAsset} against={quote} />}
              {tab === 'deposits' && <Moves key={tab} moves={deposits} base={base} quote={quote} empty="No deposits" />}
              {tab === 'withdrawals' && <Moves key={tab} moves={withdrawals} base={base} quote={quote} empty="No withdrawals" />}
              {tab === 'holders' && <Holders holders={holders} pool={pool} supply={totalLpSupplyRaw} />}
            </div>
          </section>
        </div>
        <aside className="order-first min-w-0 space-y-4 xl:order-none">
          <section aria-label="Your liquidity" className={PANEL}>
            <div className="mb-2 flex items-center justify-between pl-2">
              <h2 className="text-xl font-semibold text-zinc-100">Your liquidity</h2>
              <FormSettings><PoolSlippageSetting value={poolSlippage} onChange={setPoolSlippage} /></FormSettings>
            </div>
            {position && position.balance.balance_raw > 0 && <Yours position={position} worth={(b, q) => worth(inQuote(b, q))} />}
            <PoolManagePanel pool={pool} position={position} walletStatus={walletStatus} address={address} slippagePercent={poolSlippage} />
          </section>
          <section aria-label="About this pool" className={PANEL}>
            <div className="px-2">
              <h2 className="text-xl font-semibold text-zinc-100">In the pool</h2>
              <p className="mt-3 text-3xl font-semibold tabular-nums tracking-[-0.02em] text-zinc-50">{worth(reserveQuote * 2)}</p>
              <p className="tabular-nums text-zinc-400">{quantity(reserveBase)} {base} and {quantity(reserveQuote)} {quote}</p>
              <dl className="mt-3 border-t border-zinc-800 pt-3">
                <Fact label="Traded in 30 days">{traded == null ? '–' : worth(traded)}</Fact>
                <Fact label="Fees in 30 days">{worth(inQuote(pool.display_fees_30d_base, pool.display_fees_30d_quote))}</Fact>
                <Fact label="Which pays, a year">{pool.implied_fee_apy_30d == null ? '–' : `${(pool.implied_fee_apy_30d * 100).toFixed(1)}%`}</Fact>
                <Fact label="Trades so far">{pool.match_count.toLocaleString('en-US')}</Fact>
                <Fact label="Pool token"><a href={`https://www.xcp.io/asset/${lpAsset}`} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{lpAsset}</a></Fact>
              </dl>
            </div>
          </section>
        </aside>
      </div>
    </main>
  )
}

const CAVEATS: Record<string, string> = {
  lp_balance_changed_outside_pool_deposit_withdraw: 'Some of your pool tokens were sent or received, so what you put in is a guess.',
  pool_restarted: 'This pool was started again, so what you put in is a guess.',
}

function Yours({ position: p, worth }: { position: PoolAddressPosition; worth: (base: number, quote: number) => string }) {
  const { quantity } = useDisplayPreferences()
  const both = (d: { base_quantity: number; quote_quantity: number; base_asset: string; quote_asset: string }) => `${quantity(d.base_quantity)} ${d.base_asset} and ${quantity(d.quote_quantity)} ${d.quote_asset}`
  return (
    <div className="mb-3 px-2 tabular-nums">
      <p className="text-3xl font-semibold tracking-[-0.02em] text-zinc-50">{worth(p.display_claim.base_quantity, p.display_claim.quote_quantity)}</p>
      <p className="text-zinc-400">{both(p.display_claim)}, {p.ownership == null ? '–' : `${(p.ownership * 100).toFixed(2)}%`} of the pool</p>
      <p className="text-zinc-400">You put in {both(p.display_net_deposited)}</p>
      {p.position_basis.caveats.map((c) => <p key={c} className="mt-1 text-sm text-amber-300">{CAVEATS[c] ?? c}</p>)}
    </div>
  )
}

/** What people have put in, or taken out, newest first. */
function Moves({ moves, base, quote, empty }: { moves: (PoolDeposit | PoolWithdrawal)[]; base: string; quote: string; empty: string }) {
  const { quantity } = useDisplayPreferences()
  const now = useNow()
  const [shown, more] = useStretch(moves, 10)
  if (!moves.length) return <Empty>{empty}</Empty>
  return (
    <>
      <ul className="tabular-nums">
        {shown.map((m) => {
          const [a, b] = m.asset_a === base ? [m.quantity_a, m.quantity_b] : [m.quantity_b, m.quantity_a]
          return (
            <li key={m.event_index} className="flex h-12 items-center gap-4 rounded-xl px-2">
              <AddressLink address={m.source} className="text-zinc-300 underline-offset-4 hover:underline max-sm:hidden" />
              <span className="min-w-0 flex-1 truncate text-zinc-100 sm:text-right">{quantity(a)} {base} and {quantity(b)} {quote}</span>
              <a href={`https://www.xcp.io/tx/${m.tx_hash}`} target="_blank" rel="noopener noreferrer" className="w-10 shrink-0 text-right text-zinc-400 underline-offset-4 hover:underline">{now ? age(m.block_time, now) : ''}</a>
            </li>
          )
        })}
      </ul>
      {more}
    </>
  )
}

function Holders({ holders, pool, supply }: { holders: PoolHolder[]; pool: PoolSummary; supply: number }) {
  const { quantity } = useDisplayPreferences()
  const [shown, more] = useStretch(holders, 10)
  if (!holders.length) return <Empty>No holders</Empty>
  return (
    <>
      <ul className="tabular-nums">
        {shown.map((h) => {
          const share = supply > 0 ? h.balance_raw / supply : 0
          const address = h.owner_address ?? h.address
          return (
            <li key={h.holder} className="flex h-12 items-center gap-4 rounded-xl px-2">
              <AddressLink address={address} className="flex-1 text-zinc-300 underline-offset-4 hover:underline" />
              <span className="hidden text-zinc-400 sm:block">{quantity(pool.reserve_a * share)} {pool.asset_a} and {quantity(pool.reserve_b * share)} {pool.asset_b}</span>
              <span className="w-20 text-right text-zinc-100">{(share * 100).toFixed(2)}%</span>
            </li>
          )
        })}
      </ul>
      {more}
    </>
  )
}
