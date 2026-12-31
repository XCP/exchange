'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Choices, Controls } from '@/components/browse/page-shell'
import { AssetArt } from '@/components/home/live-table'
import { Empty, useStretch, Waiting } from '@/components/list-parts'
import { age } from '@/lib/age'
import { useAddressActivity, type ActivityKind } from '@/lib/hooks/useAddressActivity'
import { useNow } from '@/lib/hooks/useNow'

/**
 * Everything this wallet has done, newest first.
 *
 * The other tabs are all STATE — what you hold, what is still open. This is
 * the only one that answers "what happened", which is the question a wallet
 * owner actually asks most often, and it was the one thing the portfolio
 * could not answer at all.
 */

/** Grouped so the filter is short. A reader wants "my dispenser stuff", not
 *  nine separate verbs. */
const FILTERS: { key: string; label: string; kinds: ActivityKind[] }[] = [
  { key: 'all', label: 'All', kinds: [] },
  { key: 'trade', label: 'Trading', kinds: ['order', 'cancel', 'btcpay'] },
  { key: 'dispense', label: 'Dispensers', kinds: ['dispense_buy', 'dispense_sell', 'dispenser_open', 'dispenser_refill', 'dispenser_close'] },
  { key: 'pool', label: 'Pools', kinds: ['pool_deposit', 'pool_withdraw'] },
  { key: 'transfer', label: 'Transfers', kinds: ['send', 'receive', 'sweep'] },
  { key: 'issue', label: 'Issuance', kinds: ['issuance', 'mint', 'fairminter', 'destroy'] },
]

/** Colour carries direction, not category: green takes in, red gives out. */
const TONE: Partial<Record<ActivityKind, string>> = {
  dispense_buy: 'text-green-400',
  receive: 'text-green-400',
  mint: 'text-green-400',
  pool_withdraw: 'text-green-400',
  dispense_sell: 'text-red-400',
  send: 'text-red-400',
  pool_deposit: 'text-red-400',
  destroy: 'text-red-400',
  cancel: 'text-zinc-500',
}

const LABEL: Record<ActivityKind, string> = {
  order: 'Order',
  cancel: 'Cancel',
  dispenser_open: 'Dispenser',
  dispenser_refill: 'Refill',
  dispenser_close: 'Close',
  dispense_buy: 'Buy',
  dispense_sell: 'Sale',
  pool_deposit: 'Deposit',
  pool_withdraw: 'Withdraw',
  send: 'Send',
  receive: 'Receive',
  issuance: 'Issue',
  mint: 'Mint',
  fairminter: 'Fairminter',
  sweep: 'Sweep',
  destroy: 'Destroy',
  btcpay: 'BTC pay',
  other: '—',
}

export function PortfolioActivity({ address }: { address: string }) {
  const { activity, isLoading, error } = useAddressActivity(address)
  const now = useNow()
  const [filter, setFilter] = useState('all')
  const active = FILTERS.find((f) => f.key === filter) ?? FILTERS[0]
  const of = (kinds: ActivityKind[]) => (kinds.length ? activity.filter((r) => kinds.includes(r.kind)) : activity)
  const [rows, more] = useStretch(of(active.kinds), 25)
  if (isLoading && !activity.length) return <Waiting rows={12} />
  if (!activity.length) return <Empty>{error ? 'Could not load this just now.' : 'Nothing has happened in this wallet yet.'}</Empty>
  return (
    <>
      {/* A filter with nothing behind it is a dead control. */}
      <Controls><Choices label="Show" options={FILTERS.filter((f) => f.key === 'all' || of(f.kinds).length).map((f) => [f.key, f.label] as const)} value={filter} onChange={setFilter} /></Controls>
      <ul className="mt-2 tabular-nums">
        {rows.map((r) => (
          <li key={r.key} className="relative flex min-h-12 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-zinc-800/60 lg:gap-4">
            <span className={`w-16 shrink-0 sm:w-24 font-semibold ${TONE[r.kind] ?? 'text-zinc-300'}`}>{LABEL[r.kind]}</span>
            {r.asset ? <AssetArt asset={r.asset} className="hidden size-7 rounded-md sm:flex" size={28} /> : <span className="hidden w-7 shrink-0 sm:block" />}
            <span className="min-w-0 flex-1 text-pretty text-zinc-100">
              {r.href ? <Link href={r.href}><span aria-hidden className="absolute inset-0" />{r.summary}</Link> : r.summary}
              {r.status && r.status !== 'open' && <span className="text-zinc-500">, {r.status}</span>}
            </span>
            <a href={`https://www.xcp.io/tx/${r.txHash}`} target="_blank" rel="noopener noreferrer" title="View on XCP.io" className="relative shrink-0 py-1 text-sm text-zinc-500 underline-offset-4 hover:text-zinc-100 hover:underline">{r.time && now > 0 ? age(r.time, now) : '–'}</a>
          </li>
        ))}
      </ul>
      {more}
    </>
  )
}
