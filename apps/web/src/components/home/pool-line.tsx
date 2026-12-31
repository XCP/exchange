'use client'

import { Fragment } from 'react'
import { useHomeTrade } from '@/components/home/trade-state'
import { useToPick } from '@/components/home/use-pick'
import { useDisplayPreferences } from '@/lib/display-preferences'
import type { PoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import type { FeedRow } from '@/lib/live-feed'
import { splitZeros } from '@/lib/read-number'

/** DRAFT: three ways to show a pool among orders. Two of these go once one is chosen. */
export const LOOKS = ['Merged', 'Divider', 'Ladder'] as const
export type PoolLook = (typeof LOOKS)[number]

export function LookSwitch({ look, onChange }: { look: PoolLook; onChange: (l: PoolLook) => void }) {
  return (
    <div role="group" aria-label="Draft: how the pool looks" className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 rounded-full bg-zinc-100 p-1 shadow-2xl">
      {LOOKS.map((l) => (
        <button key={l} type="button" aria-pressed={look === l} onClick={() => onChange(l)} className={`h-10 rounded-full px-4 font-semibold ${look === l ? 'bg-zinc-900 text-zinc-50' : 'text-zinc-700'}`}>{l}</button>
      ))}
    </div>
  )
}

const TONE = { buy: 'text-green-400', sell: 'text-red-400', plain: '' } as const

function usePool(offers: FeedRow[]) {
  const trade = useHomeTrade()
  const toPick = useToPick()
  const { price } = useDisplayPreferences()
  return offers.map((r) => ({
    row: r,
    lit: trade?.pick?.key === r.key,
    shown: price(r.paid!.amount / r.amount!, 'XCP'),
    take: () => { const p = toPick(r); if (p) trade?.choose(p) },
  }))
}

function Number({ children }: { children: string }) {
  const [zeros, digits, padding] = splitZeros(children)
  return <><span className="text-zinc-500">{zeros}</span>{digits}<span className="text-zinc-500">{padding}</span></>
}

/** Two prices to take, and beside them one cell for what is true of both. */
export function MergedPool({ offers, venue, asset }: { offers: FeedRow[]; venue: PoolVenue; asset: string }) {
  const sides = usePool(offers)
  const { quantity } = useDisplayPreferences()
  return (
    <li className="my-1 border-y border-zinc-700/70 py-1 tabular-nums sm:flex sm:items-stretch">
      <div className="min-w-0 flex-1">
        {sides.map(({ row, shown, lit, take }) => (
          <button key={row.key} type="button" onClick={take} className={`flex h-12 w-full items-center gap-4 rounded-xl px-2 text-left transition-colors hover:bg-zinc-800/60 ${lit ? 'bg-zinc-800/60' : ''}`}>
            <span className={`w-10 shrink-0 font-semibold sm:w-16 ${TONE[row.tone]}`}>{row.verb}</span>
            <span className="flex-1 font-medium text-zinc-100">Pool</span>
            <span className="flex gap-1.5 whitespace-nowrap text-zinc-100"><span><Number>{shown.number}</Number></span><span className="w-9 text-zinc-500">{shown.unit}</span></span>
          </button>
        ))}
      </div>
      <p className="flex flex-col justify-center px-2 py-2 text-sm text-zinc-400 sm:ml-4 sm:w-56 sm:border-l sm:border-zinc-700/70 sm:py-0 sm:text-right md:w-86">
        <span className="text-base text-zinc-100">{quantity(venue.asset_reserve)} {asset} <span className="text-zinc-500">and</span> {quantity(venue.counter_reserve)} XCP</span>
        <span>Price moves with each trade</span>
      </p>
    </li>
  )
}

/** One thin line where the sellers stop and the buyers start. */
export function DividerPool({ offers }: { offers: FeedRow[] }) {
  const sides = usePool(offers).reverse()
  return (
    <li className="flex items-center gap-4 px-2 py-2 tabular-nums">
      <span aria-hidden className="hidden h-px flex-1 bg-zinc-700 sm:block" />
      <span className="flex flex-wrap items-center justify-center gap-x-1.5 text-zinc-400">
        <span className="font-medium text-zinc-100">Pool</span>
        {sides.map(({ row, shown, take, lit }, i) => (
          <Fragment key={row.key}>
            {i > 0 && <span>and</span>}
            <button type="button" onClick={take} className={`h-10 whitespace-nowrap rounded-lg px-1 underline-offset-4 hover:underline ${lit ? 'underline' : ''}`}>
              {row.tone === 'buy' ? 'buys at' : 'sells at'} <span className="font-medium text-zinc-100"><Number>{shown.number}</Number></span>
            </button>
          </Fragment>
        ))}
        <span className="text-zinc-500">XCP</span>
      </span>
      <span aria-hidden className="hidden h-px flex-1 bg-zinc-700 sm:block" />
    </li>
  )
}
