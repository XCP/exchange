'use client'

import { useEffect, useRef, useState } from 'react'
import BigNumber from 'bignumber.js'
import Image from 'next/image'
import Link from 'next/link'
import { HomeTrade } from '@/components/home/home-trade'
import { AssetArt, Change, Digits } from '@/components/home/live-table'
import { Tagline } from '@/components/home/tagline'
import { useHomeTrade, type Pick } from '@/components/home/trade-state'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useTradingMempool } from '@/lib/hooks/useMempool'
import { useBtcPrice, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { usePriceHistory } from '@/lib/hooks/usePriceHistory'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { XCP_IMG_BASE } from '@/utils/constants'

const DAYS = 30

/**
 * What this is, beside the means to do it. Once a row is picked the words make
 * way for the thing itself. The form keeps its place either way: it is what
 * someone is about to click.
 */
export function Hero() {
  const trade = useHomeTrade()
  const box = useRef<HTMLElement>(null)
  const version = trade?.version ?? 0
  const pick = trade?.pick

  useEffect(() => {
    if (!version) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    box.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
    // Stepping along the list keeps its place on the button.
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true })
  }, [version])

  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-label="Trade"
      className="mb-4 mt-2 grid scroll-mt-28 grid-cols-1 overflow-hidden rounded-3xl bg-zinc-900/60 outline-none sm:scroll-mt-24 lg:min-h-[35.75rem] lg:grid-cols-[minmax(0,1fr)_28.5rem]"
    >
      {pick ? <Picked pick={pick} /> : <Welcome />}
      <div className="self-start p-3 pt-0 sm:p-5 lg:pl-0">
        <HomeTrade />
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
          <Ticker asset="XCP" usd={xcpUsd} change={xcpToday} />
          <Ticker asset="BTC" usd={btcUsd} change={sinceYesterday(btcUsd, month.map((r) => r.btc))} />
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
        <Change value={change} quiet />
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
 * beside the price is up, grey otherwise, so the two always agree and the front
 * page never greets anyone in red.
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

/** The row the form is set up from, at a size worth looking at. */
function Picked({ pick }: { pick: Pick }) {
  const trade = useHomeTrade()
  const { plan } = pick
  const [asset, label] = plan.kind !== 'swap' ? [plan.asset, plan.label] : plan.give === 'XCP' ? [plan.get, plan.getLabel] : [plan.give, plan.giveLabel]
  return (
    <div className="flex min-w-0 flex-col px-5 pb-4 pt-3 sm:px-10 sm:pb-10 sm:pt-6">
      <div className="-mx-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => document.getElementById('activity')?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
          className="h-11 px-2 font-medium text-zinc-400 transition-colors hover:text-zinc-100"
        >
          Back to list
        </button>
        <span className="ml-auto flex">
          <Step label="Previous" to={trade?.previous} path="M10 3L5 8l5 5" />
          <Step label="Next" to={trade?.next} path="M6 3l5 5-5 5" />
        </span>
        <button type="button" aria-label={`Put ${label} away`} onClick={() => trade?.clear()} className="flex size-11 items-center justify-center rounded-full text-zinc-400 transition-colors hover:text-zinc-100">
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M3.5 3.5l9 9m0-9l-9 9" /></svg>
        </button>
      </div>
      <div className="flex flex-1 items-center gap-4 sm:gap-8">
        <Art key={asset} asset={asset} />
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-2xl font-semibold leading-tight tracking-[-0.03em] text-zinc-50 sm:text-4xl">{label}</h2>
          <div role="status">
            <p className="mt-2 text-zinc-400 sm:mt-4 sm:text-lg">{pick.summary}</p>
            {pick.price && (
              <p className="mt-0.5 tabular-nums sm:mt-1">
                <span className="whitespace-nowrap text-xl font-semibold tracking-[-0.02em] text-zinc-50 sm:text-3xl">
                  <Digits>{pick.price.number}</Digits> <span className="text-base font-medium tracking-normal text-zinc-500">{pick.price.unit}</span>
                </span>{' '}
                <span className="block text-zinc-400 sm:mt-1">{pick.price.money}{pick.price.money && ' each'}</span>
              </p>
            )}
          </div>
          <div className="hidden sm:block"><Notes pick={pick} /></div>
          <Link href={`/${encodeURIComponent(label)}`} className="mt-1 inline-flex h-11 items-center font-medium text-zinc-400 underline-offset-4 transition-colors hover:text-zinc-100 hover:underline sm:mt-3">
            Chart and history
          </Link>
        </div>
      </div>
      <div className="sm:hidden"><Notes pick={pick} /></div>
    </div>
  )
}

function Step({ label, to, path }: { label: string; to?: (() => void) | null; path: string }) {
  return (
    <button type="button" aria-label={label} disabled={!to} onClick={() => to?.()} className="flex size-11 items-center justify-center rounded-full text-zinc-400 transition-colors hover:text-zinc-100 disabled:text-zinc-700">
      <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
    </button>
  )
}

function Art({ asset }: { asset: string }) {
  const [broken, setBroken] = useState(false)
  if (broken || asset === 'BTC') return <AssetArt asset={asset} className="size-20 rounded-2xl sm:size-52" size={208} />
  return (
    <Image
      src={`${XCP_IMG_BASE}/full/${asset}`}
      alt=""
      width={240}
      height={320}
      unoptimized
      onError={() => setBroken(true)}
      className="size-24 shrink-0 object-contain transition duration-300 starting:scale-95 starting:opacity-0 motion-reduce:transition-none sm:h-80 sm:w-60"
    />
  )
}

/** Things worth knowing before taking this particular offer. */
function Notes({ pick }: { pick: Pick }) {
  const trade = useHomeTrade()
  const { price } = useDisplayPreferences()
  const { plan } = pick
  const { dispensers, isLoading } = useAssetDispensers(plan.kind === 'dispenser' ? plan.asset : '', 200)
  const { entries } = useTradingMempool()

  if (plan.kind === 'order') {
    const [gives, gets] = plan.side === 'buy' ? [plan.quote, plan.asset] : [plan.asset, plan.quote]
    const ahead = entries.some((e) => e.kind === 'order' && e.give_asset === gives && e.get_asset === gets)
    return ahead && <Note>Someone else has an order waiting that may fill this first. If it does, yours stays open until it fills, expires or you cancel it.</Note>
  }
  if (plan.kind !== 'dispenser' || isLoading) return null
  const inStock = dispensers.filter((d) => Number(d.give_remaining) > 0)
  const mine = inStock.find((d) => d.source === plan.address)
  if (!mine) return inStock.length > 0 && <Note>That dispenser is sold out or closed. The form has the cheapest one still open.</Note>
  const cheaper = inStock.find((d) => new BigNumber(d.price_normalized).lt(new BigNumber(mine.price_normalized).times(0.999)))
  if (!cheaper) return null
  const at = price(cheaper.price_normalized, 'BTC')
  return (
    <Note>
      Another dispenser sells it for {at.number} {at.unit}.{' '}
      <button
        type="button"
        onClick={() => trade?.choose({ key: cheaper.tx_hash, plan: { ...plan, address: cheaper.source }, summary: 'The cheapest dispenser open', price: { ...at, money: '' } })}
        className="font-semibold underline underline-offset-2"
      >
        Use that one
      </button>
    </Note>
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-pretty rounded-2xl bg-amber-400/10 px-4 py-3 text-sm text-amber-200">{children}</p>
}
