'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { AssetArt, Change, Digits } from '@/components/home/live-table'
import { useUsdPer } from '@/components/home/use-pick'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { MISSING } from '@/lib/read-number'

export interface MarketRow {
  key: string
  href: string
  /** One picture for an asset, two for a pool. */
  art: string[]
  label: string
  /** The last price of one, and what it is in. */
  price: { amount: number; unit: string } | null
  change: number | null
  /** What changed hands or is held, in XCP or BTC. */
  worth: { amount: number; unit: 'XCP' | 'BTC' } | null
  count: number
  last: ReactNode
}

interface Heads { name: string; worth: string; count: string; last: string }

/** Markets one to a line, on the same grid as the homepage's lists. */
export function MarketRows({ rows, heads, loading, empty, pools = false }: { /** Pools have no change to show, and count money traded rather than trades. */ pools?: boolean; rows: MarketRow[]; heads: Heads; loading: boolean; empty: string }) {
  const { price, money, quantity } = useDisplayPreferences()
  const usdPer = useUsdPer()
  if (!rows.length) return loading ? <Waiting /> : <p className="px-2 py-14 text-zinc-500">{empty}</p>
  const wide = rows.some((r) => (r.price?.unit.length ?? 0) > 4)
  return (
    <>
      <div className="hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 lg:flex">
        <span className="flex-1">{heads.name}</span>
        <span className={`flex justify-end gap-1.5 ${wide ? 'w-54' : 'w-40'}`}>Price<span className={wide ? 'w-22' : 'w-9'} /></span>
        {!pools && <span className="w-20 text-right">Change</span>}
        <span className="w-28 text-right">{heads.worth}</span>
        <span className={`${pools ? 'w-24' : 'w-16'} text-right`}>{heads.count}</span>
        <span className="w-20 text-right">{heads.last}</span>
      </div>
      <ul className={`transition-opacity ${loading ? 'opacity-60' : ''}`}>
        {rows.map((r) => {
          const shown = r.price && price(r.price.amount, r.price.unit)
          const rate = r.worth && usdPer[r.worth.unit]
          const worth = r.worth == null ? MISSING : rate == null ? `${quantity(r.worth.amount)} ${r.worth.unit}` : money(r.worth.amount * rate)
          const readable = shown && <><Digits>{shown.number}</Digits> <span className="text-zinc-500">{shown.unit}</span></>
          return (
            <li key={r.key} className="relative flex h-15 items-center gap-3 rounded-xl px-2 tabular-nums transition-colors hover:bg-zinc-800/60 lg:gap-4">
              <span className="flex shrink-0">
                {r.art.map((a, i) => <AssetArt key={a} asset={a} className={`size-9 ${r.art.length > 1 ? 'rounded-full ring-2 ring-[#121215]' : 'rounded-lg'} ${i ? '-ml-2.5' : ''}`} size={36} />)}
              </span>
              <div className="min-w-0 flex-1">
                <Link href={r.href} className="block truncate font-medium text-zinc-100"><span aria-hidden className="absolute inset-0" />{r.label}</Link>
                <span className="block truncate text-sm text-zinc-400 lg:hidden">{readable}</span>
              </div>
              <span className={`hidden shrink-0 justify-end gap-1.5 whitespace-nowrap text-zinc-100 lg:flex ${wide ? 'w-54' : 'w-40'}`}>
                {shown ? <><span><Digits>{shown.number}</Digits></span><span className={`truncate text-zinc-500 ${wide ? 'w-22' : 'w-9'}`}>{shown.unit}</span></> : MISSING}
              </span>
              {!pools && <span className="hidden w-20 shrink-0 justify-end lg:flex"><Change value={r.change} /></span>}
              <span className="flex shrink-0 flex-col items-end lg:w-28" title={r.worth ? `${quantity(r.worth.amount)} ${r.worth.unit}` : undefined}>
                <span className="text-zinc-100">{worth}</span>
                <span className="text-sm text-zinc-400 lg:hidden">{pools ? <>{r.last} a year</> : <Change value={r.change} />}</span>
              </span>
              <span className={`hidden shrink-0 text-right text-zinc-300 lg:block ${pools ? 'w-24' : 'w-16'}`}>{!pools ? r.count.toLocaleString('en-US') : usdPer.XCP == null ? MISSING : money(r.count * usdPer.XCP)}</span>
              <span className={`hidden w-20 shrink-0 text-right lg:block ${pools ? 'text-zinc-100' : 'text-sm text-zinc-500'}`}>{r.last}</span>
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** As tall as a full page of rows, so nothing below jumps when they arrive. */
function Waiting() {
  return <ul aria-hidden>{Array.from({ length: 12 }, (_, i) => <li key={i} className="flex h-15 items-center gap-4 px-2"><span className="size-9 rounded-lg bg-zinc-800" /><span className="h-4 w-40 rounded bg-zinc-800" /><span className="ml-auto h-4 w-24 rounded bg-zinc-800" /></li>)}</ul>
}
