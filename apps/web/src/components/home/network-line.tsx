'use client'

import Link from 'next/link'
import { Change } from '@/components/home/live-table'
import { usePriceHistory } from '@/lib/hooks/usePriceHistory'
import { useBtcPrice, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useDisplayPreferences } from '@/lib/display-preferences'

const DAYS = 30

/** The two prices everything here is quoted in: now, since yesterday, and the month's shape. */
export function NetworkLine() {
  const { xcpUsd } = useXcpPrice()
  const btcUsd = useBtcPrice()
  const { rows } = usePriceHistory(false)
  const month = rows.slice(-DAYS)
  return (
    <div className="mt-9 grid grid-cols-2 gap-x-6 sm:flex sm:gap-x-12">
      <Ticker asset="XCP" usd={xcpUsd} days={month.map((r) => r.xcp)} />
      <Ticker asset="BTC" usd={btcUsd} days={month.map((r) => r.btc)} />
    </div>
  )
}

function Ticker({ asset, usd, days }: { asset: string; usd: number | null; days: number[] }) {
  const { fiat } = useDisplayPreferences()
  const yesterday = days.at(-2)
  const change = usd == null || !yesterday ? null : (usd / yesterday - 1) * 100
  const price = usd == null ? '–' : fiat(usd).replace(/^USD\s/, '$').replace(/(\d,\d{3})\.\d\d$/, '$1')
  return (
    <Link href={`/price/${asset}`} className="group block tabular-nums">
      <span className="flex items-center gap-2.5 text-zinc-400 transition-colors group-hover:text-zinc-100">
        {asset}
        <Change value={change} />
        <span className="text-sm text-zinc-500">today</span>
      </span>
      <span className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-4">
        {/* Keyed by the price, so a new one replays the flash. */}
        <span key={price} className="price-tick text-3xl font-semibold tracking-[-0.03em] text-zinc-50">{price}</span>
        <Trend values={days} />
      </span>
    </Link>
  )
}

/** Thirty days as a line, ending on now. Uncoloured: the arrow speaks for today, and a
 * month pointing the other way in the other colour would read as a contradiction. */
function Trend({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="h-9 w-24" />
  const low = Math.min(...values)
  const range = Math.max(...values) - low || 1
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 96},${33 - ((v - low) / range) * 30}`).join(' ')
  const up = values.at(-1)! >= values[0]
  return (
    <svg viewBox="0 0 96 36" className="h-9 w-24 overflow-visible text-zinc-500" role="img" aria-label={`${up ? 'Up' : 'Down'} over 30 days`}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx="96" cy={33 - ((values.at(-1)! - low) / range) * 30} r="2.5" className="fill-zinc-100" />
    </svg>
  )
}
