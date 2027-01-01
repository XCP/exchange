'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { HomeTrade } from '@/components/home/home-trade'
import { Change } from '@/components/home/live-table'
import { Tagline } from '@/components/home/tagline'
import { useHomeTrade } from '@/components/home/trade-state'
import { useViewerAddress } from '@/components/home/use-viewer-address'
import { Viewer } from '@/components/home/viewer'
import { useBtcPrice, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { usePriceHistory } from '@/lib/hooks/usePriceHistory'
import { useDisplayPreferences } from '@/lib/display-preferences'

const DAYS = 30

/**
 * What this is, beside the means to do it. Once a row is picked the words make
 * way for the thing itself. The form keeps its place either way: it is what
 * someone is about to click. On an asset's own page it opens on that asset.
 */
export function Hero({ asset }: { asset?: { name: string; label: string } }) {
  const trade = useHomeTrade()
  const box = useRef<HTMLElement>(null)
  const form = useRef<HTMLDivElement>(null)
  const own = asset != null
  const version = trade?.version ?? 0
  const acting = trade?.acting ?? false
  const pick = trade?.pick
  // On a phone the form would push everything else a screen down, so beside an asset it waits for Buy or Sell.
  const waiting = own ? version === 0 : trade?.viewed != null && !acting
  useViewerAddress(!own)

  useEffect(() => {
    if (!version) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // To act on something, or where the picture has been seen, bring the form up, and only if it is out of sight.
    // On a phone it has only just appeared and is still growing, so it is placed by its top.
    const [target, block] = own || acting ? [form.current, window.matchMedia('(min-width: 64rem)').matches ? 'nearest' as const : 'start' as const] : [box.current, 'start' as const]
    target?.scrollIntoView({ block, behavior: calm ? 'auto' : 'smooth' })
    // Stepping along the list keeps its place on the button.
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true })
  }, [version, own, acting])

  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-label="Trade"
      className={`mb-4 mt-2 grid scroll-mt-28 grid-cols-1 overflow-hidden rounded-3xl bg-zinc-900/60 outline-none sm:scroll-mt-24 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem] ${own ? 'lg:min-h-[35rem]' : 'lg:min-h-[37.75rem]'}`}
    >
      {asset ? <Viewer page asset={asset.name} label={asset.label} pick={pick ?? null} /> : trade?.viewed ? <Viewer {...trade.viewed} pick={pick ?? null} /> : <Welcome />}
      <div ref={form} className={`scroll-mb-10 scroll-mt-28 self-start px-5 pb-5 sm:scroll-mt-24 sm:pt-5 lg:pl-0 ${waiting ? 'max-lg:hidden' : ''}`}>
        <HomeTrade asset={asset} />
      </div>
    </section>
  )
}

function Welcome() {
  const { xcpUsd } = useXcpPrice()
  const btcUsd = useBtcPrice()
  const { rows } = usePriceHistory(false)
  const month = rows.slice(-DAYS)
  const xcpToday = sinceYesterday(xcpUsd, month.map((r) => r.xcp))
  return (
    <div className="flex min-w-0 flex-col">
      <div className="px-5 pt-8 sm:px-10 sm:pt-12">
        <h1 aria-label="Trade XCP on Bitcoin" className="text-[3.25rem] font-semibold leading-none tracking-[-0.04em] text-zinc-50 sm:text-[5.25rem]">
          <span className="block">Trade XCP</span> <span className="block text-zinc-400">on <Bitcoin /></span>
        </h1>
        <Tagline />
        <div className="mt-8 flex gap-x-10">
          <Ticker asset="BTC" usd={btcUsd} change={sinceYesterday(btcUsd, month.map((r) => r.btc))} />
          <Ticker asset="XCP" usd={xcpUsd} change={xcpToday} />
        </div>
      </div>
      <Month values={month.map((r) => r.xcp)} up={(xcpToday ?? 0) >= 0.05} />
    </div>
  )
}

/**
 * Warms to Bitcoin's orange a letter at a time under the pointer, and takes
 * longer to cool than it did to warm. Colour only, so the type stays crisp and
 * nothing moves.
 */
function Bitcoin() {
  return (
    <span className="group/coin inline-block cursor-default">
      {[...'Bitcoin'].map((letter, i) => (
        <span
          key={i}
          style={{ transitionDelay: `${i * 35}ms` }}
          className="transition-colors duration-900 ease-in-out group-hover/coin:text-[#f7931a] group-hover/coin:duration-300 group-hover/coin:ease-out motion-reduce:delay-0!"
        >
          {letter}
        </span>
      ))}
    </span>
  )
}

/** Percent since yesterday's close, or null while either price is missing. */
function sinceYesterday(now: number | null, days: number[]): number | null {
  const yesterday = days.at(-2)
  return now == null || !yesterday ? null : (now / yesterday - 1) * 100
}

function Ticker({ asset, usd, change }: { asset: string; usd: number | null; change: number | null }) {
  const { money } = useDisplayPreferences()
  const price = money(usd)
  return (
    <Link href={`/price/${asset}`} className="group block tabular-nums">
      <span className="flex items-center gap-2 text-zinc-400 transition-colors group-hover:text-zinc-100">
        {asset}
        <Change value={change} />
        <span className="hidden text-sm text-zinc-500 sm:inline">today</span>
      </span>
      {/* Keyed by the price, so a new one replays the flash. */}
      <span key={price} className="price-tick mt-1 block text-3xl font-semibold tracking-[-0.03em] text-zinc-50">{price}</span>
    </Link>
  )
}

const W = 600
const H = 160

/**
 * A month of XCP running along the foot of the panel. Green when today's change
 * is up, grey otherwise: a fall is red in the figure beside the price, never here.
 */
function Month({ values, up }: { values: number[]; up: boolean }) {
  const ready = values.length > 1
  const low = Math.min(...values)
  const range = Math.max(...values) - low || 1
  const y = (v: number) => H - 24 - ((v - low) / range) * (H - 34)
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${(i / (values.length - 1)) * W},${y(v)}`).join('')
  return (
    <div className={`relative mt-6 h-28 lg:mt-auto lg:h-40 ${up ? 'text-green-400' : 'text-zinc-500'}`}>
      {ready && (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full" role="img" aria-label={`XCP price over the last ${DAYS} days`}>
            <defs>
              <linearGradient id="month" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={`${line}V${H}H0Z`} fill="url(#month)" />
            <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <p className="absolute bottom-3 left-5 text-sm text-zinc-500 sm:left-10">XCP, {DAYS} days</p>
        </>
      )}
    </div>
  )
}
