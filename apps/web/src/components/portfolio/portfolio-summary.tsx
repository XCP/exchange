'use client'

import type { ReactNode } from 'react'
import { PANEL } from '@/components/home/live-table'
import { useWorth } from '@/components/portfolio/use-worth'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useHistoryTotal } from '@/lib/hooks/useHistoryPage'
import { useAddressPools } from '@/lib/hooks/usePools'

/** What it would all fetch now, and where the rest of it is. */
export function PortfolioSummary({ address }: { address: string }) {
  const { money, quantity } = useDisplayPreferences()
  const { holdings, priced, xcpUsd } = useWorth(address)
  const pools = useAddressPools(address)
  const listing = { status: 'open', source: address, include_hidden: '1' }
  const orders = useHistoryTotal(`/orders/latest?${new URLSearchParams({ ...listing, fillable: '1' })}`)
  const dispensers = useHistoryTotal(`/dispensers/latest?${new URLSearchParams(listing)}`)
  const worth = (xcp: number) => (xcpUsd == null ? `${quantity(xcp)} XCP` : money(xcp * xcpUsd))
  const xcp = holdings.find((h) => h.asset === 'XCP')?.held ?? 0
  const tokens = holdings.filter((h) => h.asset !== 'XCP')
  const wanted = tokens.filter((h) => h.now > 0 || h.other)
  const total = holdings.reduce((n, h) => n + h.now, 0)
  const pooled = pools.pools.reduce((n, p) => {
    const share = p.total_lp_supply_raw > 0 ? p.balance_raw / p.total_lp_supply_raw : 0
    return n + share * 2 * (p.asset_a === 'XCP' ? p.reserve_a : p.asset_b === 'XCP' ? p.reserve_b : 0)
  }, 0)
  const count = (n: number | null | undefined) => (n == null ? '–' : n.toLocaleString('en-US'))
  return (
    <section aria-label="Worth" className={`tabular-nums ${PANEL}`}>
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-5 px-2 py-1">
        <div>
          <p className="text-zinc-400">Sells now for</p>
          <p className="mt-1 text-4xl font-semibold tracking-[-0.03em] text-zinc-50">{priced ? worth(total) : '–'}</p>
        </div>
        <dl className="grid grow grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4 lg:max-w-3xl">
          <Part name="XCP">{priced ? quantity(xcp) : '–'}</Part>
          <Part name="Tokens wanted">{priced ? <>{count(wanted.length)} <span className="font-normal text-zinc-500">of {count(tokens.length)}</span></> : '–'}</Part>
          <Part name="In pools">{pools.isLoading || pools.error ? '–' : pooled > 0 ? worth(pooled) : '0'}</Part>
          <Part name="Listed">{count(orders == null || dispensers == null ? null : orders + dispensers)}</Part>
        </dl>
      </div>
    </section>
  )
}

function Part({ name, children }: { name: string; children: ReactNode }) {
  return <div><dt className="text-sm text-zinc-400">{name}</dt><dd className="mt-0.5 truncate text-xl font-semibold tracking-[-0.02em] text-zinc-50">{children}</dd></div>
}
