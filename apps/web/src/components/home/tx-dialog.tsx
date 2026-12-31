'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { AssetArt, Digits, LiveDot } from '@/components/home/live-table'
import type { Pick } from '@/components/home/trade-state'
import { useOffers } from '@/components/home/use-offers'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { age } from '@/lib/age'
import type { Expected } from '@/lib/expected-match'
import { useHolding } from '@/lib/hooks/useHolding'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { useNow } from '@/lib/hooks/useNow'
import { useRateThen } from '@/lib/hooks/useRateThen'
import { useSales } from '@/lib/hooks/useSales'
import { useTxDetails } from '@/lib/hooks/useTxDetails'
import type { FeedRow } from '@/lib/live-feed'
import { priceRange, type Sale } from '@/lib/sales'
import type { Part } from '@/lib/tx-details'
import { against, lifeOf, standing, type Step } from '@/lib/tx-story'
import { XCP_IMG_BASE } from '@/utils/constants'
import { formatAddress } from '@/utils/format-address'

/** The most steps of an offer's life to list; what is left out is counted. */
const MOST_STEPS = 7
const YEAR = 365 * 86_400
const TILE = 'rounded-2xl bg-zinc-800/50 px-4 py-3'
const LINK = 'underline-offset-4 transition-colors hover:text-zinc-50 hover:underline'

export interface Opened { row: FeedRow; expected?: Expected }

/** What a row is, as the start of a sentence that ends in an amount. */
function headline(r: FeedRow): string {
  const buying = r.tone === 'buy'
  if (r.tone === 'plain') return r.state ?? r.verb
  if (r.offer || r.pending) return buying ? 'Buying' : 'Selling'
  if (r.kind === 'order' && r.state !== 'Filled') return buying ? 'Wanted to buy' : 'Wanted to sell'
  return buying ? 'Bought' : 'Sold'
}

const day = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** One transaction, read rather than acted on. Slides up from the bottom on a phone. */
export function TxDialog({ opened: { row, expected }, pick, onUse, onClose }: { opened: Opened; pick: Pick | null; onUse: (pick: Pick) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog
      ref={ref}
      aria-label="Transaction details"
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close() }}
      className="mx-auto mt-auto mb-0 max-h-[92dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-3xl bg-zinc-900 text-zinc-100 outline-none transition duration-200 backdrop:bg-black/75 starting:open:translate-y-6 starting:open:opacity-0 motion-reduce:transition-none sm:my-auto sm:w-[36rem] sm:rounded-3xl"
    >
      <Details row={row} expected={expected} pick={pick} onUse={(p) => { ref.current?.close(); onUse(p) }} onClose={() => ref.current?.close()} />
    </dialog>
  )
}

/**
 * What the row could not say: what it came to on the day, whether that was
 * dear or cheap for this asset, who was on each side and what they have now,
 * and how an offer's life went.
 */
function Details({ row, expected, pick, onUse, onClose }: { row: FeedRow; expected?: Expected; pick: Pick | null; onUse: (pick: Pick) => void; onClose: () => void }) {
  const now = useNow()
  const height = useLatestBlock()?.height ?? null
  const { quantity, price: readPrice, money } = useDisplayPreferences()
  const { tx, order, match, fills, bundle, loading, failed } = useTxDetails(row)
  const rateThen = useRateThen()

  const mixed = bundle.length > 1 || row.bundle != null
  const buying = row.tone === 'buy'
  const total = mixed && tx ? { amount: Number(tx.btc_amount) / 1e8, asset: 'BTC' } : row.paid
  const each = !mixed && row.paid && row.amount ? row.paid.amount / row.amount : null
  const price = each != null && row.paid ? readPrice(each, row.paid.asset) : null
  // An offer still standing is worth what it is worth today; anything over, what it was worth then.
  const at = row.offer || row.pending ? now || null : row.timestamp
  const rate = total ? rateThen(at, total.asset) : null
  const usdEach = each != null && rate ? each * rate : null

  // The row's own address took the trade, or wrote the offer. The other one has to be looked up.
  const pool = row.kind === 'match' && !match && (tx?.events ?? []).some((e) => e.event === 'POOL_MATCH')
  const other = row.kind === 'dispense' ? tx?.destination : match ? (match.tx0_address === row.source ? match.tx1_address : match.tx0_address) : null
  const [buyer, seller] = buying ? [row.source, other] : [other, row.source]
  const traded = row.kind === 'match' || (row.kind === 'dispense' && !row.pending)
  const steps = traded
    // The offer that was taken is the older of the two, and the one the transaction belongs to.
    ? tx && row.kind === 'match' && row.timestamp && tx.block_time < row.timestamp - 3600
      ? [{ key: 'offer', what: 'Offer placed', time: tx.block_time, done: true }, { key: 'taken', what: `Taken ${age(tx.block_time, row.timestamp)} later`, time: row.timestamp, done: true }]
      : []
    : row.tone === 'plain' ? [] : lifeOf(row, fills, order, height, now)

  return (
    <div className="p-4 tabular-nums sm:p-6">
      <header className="flex items-start gap-4">
        <Link href={`/${encodeURIComponent(row.asset)}`} onClick={onClose} aria-label={`Open ${row.label}`} className="shrink-0"><Card key={row.asset} asset={row.asset} label={row.label} /></Link>
        <div className="min-w-0 flex-1 pt-1">
          <p className="flex items-center gap-1.5 text-sm">
            {row.pending ? <><LiveDot /><span className="text-amber-400">Waiting for a block, {age(row.timestamp, now)}</span></>
              : <><span className="text-zinc-100">{row.state}</span>{row.timestamp && <span className="text-zinc-400">{when(row.timestamp)}</span>}</>}
          </p>
          <h2 className="mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em] break-words text-zinc-50">
            {mixed ? <><span className="text-green-400">Bought</span> {bundle.length || row.bundle} tokens at once</> : <><span className={row.tone === 'plain' ? '' : buying ? 'text-green-400' : 'text-red-400'}>{headline(row)}</span> {row.amount != null && quantity(row.amount)} {row.label}</>}
          </h2>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="-mt-1.5 -mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-50">
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M3.5 3.5l9 9m0-9l-9 9" /></svg>
        </button>
      </header>

      <div className="mt-5 space-y-2">
        {expected && <p className={`${TILE} text-zinc-300`}>{expected.why}</p>}
        {price && each != null && row.paid && (
          <div className={TILE}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="text-2xl font-semibold tracking-[-0.02em] text-zinc-50"><Digits>{price.number}</Digits> <span className="text-base font-medium tracking-normal text-zinc-400">{price.unit}{row.amount !== 1 && ' each'}</span></span>
              {usdEach != null && <span className="text-xl font-semibold text-zinc-50">{money(usdEach, true)}{!row.offer && !row.pending && <span className="text-sm font-normal text-zinc-400"> that day</span>}</span>}
            </p>
            {row.amount !== 1 && total && <p className="flex justify-between gap-4 text-sm text-zinc-400"><span>{quantity(total.amount)} {total.asset} in all</span>{rate && <span>{money(total.amount * rate)} in all</span>}</p>}
            {usdEach != null && <Compared row={row} usd={usdEach} time={at ?? 0} />}
          </div>
        )}
        {mixed && <Bundle parts={bundle} total={total && `${quantity(total.amount)} ${total.asset}`} usd={total && rate ? money(total.amount * rate) : null} />}
        {traded ? (
          <div className="grid grid-cols-2 gap-2">
            <Party role="Buyer" address={buyer} pool={pool} loading={loading} asset={row.asset} />
            <Party role="Seller" address={seller} pool={pool} loading={loading} asset={row.asset} />
          </div>
        ) : row.source && <Party role={row.kind === 'dispenser' ? 'Seller' : row.tone === 'plain' ? 'By' : buying ? 'Buyer' : 'Seller'} address={row.source} asset={row.asset} wide />}
        {steps.length > 1 && <Life steps={steps} now={now} />}
        {failed && <p className="px-1 text-sm text-zinc-500">Some details could not be loaded just now.</p>}
      </div>

      <footer className="mt-4 flex gap-2">
        {pick && (
          <button type="button" onClick={() => onUse(pick)} className="h-12 flex-1 rounded-full bg-zinc-100 px-4 font-semibold text-zinc-950 transition-colors hover:bg-white">
            {mixed ? `Buy ${row.label} now` : action(row, pick)}
          </button>
        )}
        <a href={`https://www.xcp.io/tx/${match ? match.tx1_hash : row.txHash}`} target="_blank" rel="noopener noreferrer" className="flex h-12 flex-1 items-center justify-center rounded-full px-4 font-medium text-zinc-300 ring-1 ring-inset ring-zinc-700 transition-colors hover:bg-zinc-800 hover:text-zinc-50">View on XCP.io</a>
      </footer>
      {tx && row.kind !== 'match' && <p className="mt-3 text-center text-sm text-zinc-500">Block {tx.block_index.toLocaleString('en-US')}{tx.fee > 0 && `, ${tx.fee.toLocaleString('en-US')} sats to the miner`}</p>}
    </div>
  )
}

/** The card itself, at a size that can be made out; the plain icon for assets with no picture. */
function Card({ asset, label }: { asset: string; label: string }) {
  const [broken, setBroken] = useState(false)
  if (broken || asset === 'XCP' || asset === 'BTC') return <AssetArt asset={asset} className="size-16 rounded-2xl" size={64} />
  return <span className="relative block h-28 w-20"><Image src={`${XCP_IMG_BASE}/card/${encodeURIComponent(asset)}`} alt={label} fill unoptimized sizes="80px" onError={() => setBroken(true)} className="object-contain object-top" /></span>
}

/** This price among everything the asset has sold for, each sale in dollars of its own day. */
function Compared({ row, usd, time }: { row: FeedRow; usd: number; time: number }) {
  const { money } = useDisplayPreferences()
  const now = useNow()
  const { sales, span, isLoading } = useSales(row.asset, now && time < now - YEAR ? 'All' : null)
  const { offers } = useOffers(row.asset, row.label, null)
  const sold = row.kind === 'match' || row.kind === 'dispense' || row.state === 'Filled'
  const over = !row.offer && !row.pending
  const { before, rank } = standing(sales, span, { time, usd, sold })
  const cheapest = over ? offers.find((o) => o.verb === 'Buy' && o.waiting === undefined)?.price?.usd : null
  if (isLoading) return <div aria-busy className="mt-4 h-36" />
  if (!before && !cheapest) return null
  return (
    <>
      {sales.length >= 3 && <Dots sales={sales} usd={usd} time={time} sold={sold} now={now} />}
      <dl className="mt-3 space-y-1 text-sm">
        {before && <Fact term={!over ? 'Last sale' : span === 'sale' ? 'Sale before this' : 'Last sold for, before this'} note={day(before.time)}>{money(before.usd, true)}<Than>{against(before.usd, usd)}</Than></Fact>}
        {rank && rank.of >= 3 && <Fact term={sold ? 'Among its sales' : 'Next to its sales'}>{rank.below === rank.of ? 'Dearer than every other' : rank.below === 0 ? 'None went for less' : `Dearer than ${rank.below} of ${rank.of}`}</Fact>}
        {cheapest != null && <Fact term="Cheapest today">{money(cheapest, true)}<Than>{against(cheapest, usd)}</Than></Fact>}
      </dl>
    </>
  )
}

const Than = ({ children }: { children: string }) => (children ? <span className="ml-2 text-zinc-400">{children}</span> : null)

function Fact({ term, note, children }: { term: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-zinc-400">{term}{note && <span className="hidden text-zinc-500 sm:inline">, {note}</span>}</dt>
      <dd className="min-w-0 text-right text-zinc-100">{children}</dd>
    </div>
  )
}

/** Every sale as a dot, cheap at the bottom, this one lit. A price only asked for is a ring. */
function Dots({ sales, usd, time, sold, now }: { sales: Sale[]; usd: number; time: number; sold: boolean; now: number }) {
  const [low, high] = priceRange([...sales, { key: 'this', time, usd, price: 0, quote: '', count: 1 }])
  const inside = (v: number) => Math.min(high, Math.max(low, v))
  const from = Math.min(sales[0].time, time)
  const to = Math.max(sales.at(-1)!.time, time, now)
  const x = (t: number) => `${2 + (to === from ? 0.5 : (t - from) / (to - from)) * 96}%`
  const y = (v: number) => `${92 - (high === low ? 0.5 : Math.log(inside(v) / low) / Math.log(high / low)) * 84}%`
  const { money } = useDisplayPreferences()
  return (
    <>
      <svg role="img" aria-label={`Sales between ${money(low, true)} and ${money(high, true)}, with this one marked`} className="mt-4 block h-24 w-full overflow-visible">
        <line x1="0" x2="100%" y1={y(usd)} y2={y(usd)} className="stroke-zinc-700" strokeDasharray="3 4" />
        {sales.map((s) => <circle key={s.key} cx={x(s.time)} cy={y(s.usd)} r="3" className="fill-zinc-500" fillOpacity={0.6} />)}
        <circle cx={x(time)} cy={y(usd)} r="6" className={sold ? 'fill-green-400 stroke-zinc-900' : 'fill-zinc-900 stroke-zinc-100'} strokeWidth="2" />
      </svg>
      <p className="mt-1 flex justify-between text-xs text-zinc-500"><span>{new Date(from * 1000).getUTCFullYear()}</span><span>Today</span></p>
    </>
  )
}

/** One side of it, and what that address has of the asset today. */
function Party({ role, address, pool, loading, asset, wide }: { role: string; address: string | null | undefined; pool?: boolean; loading?: boolean; asset: string; wide?: boolean }) {
  const { quantity } = useDisplayPreferences()
  const { held: has } = useHolding(address, asset)
  const today = has != null && (has > 0 ? `Holds ${quantity(has)} today` : 'Holds none today')
  return (
    <div className={`min-w-0 ${TILE} ${wide ? 'flex items-baseline justify-between gap-4' : ''}`}>
      <p className="truncate"><span className={`text-sm text-zinc-400 ${wide ? 'mr-3' : 'block'}`}>{role}</span>{' '}
        {address ? <a href={`https://www.xcp.io/address/${address}`} target="_blank" rel="noopener noreferrer" title={address} className={`font-medium ${LINK}`}>{formatAddress(address)}</a>
          : <span className="font-medium text-zinc-300">{pool ? 'Liquidity Pool' : loading ? 'Looking…' : 'Not known'}</span>}
      </p>
      <p className="min-h-5 truncate text-sm text-zinc-400" title="In that wallet itself, not counting any it has up for sale">{today}</p>
    </div>
  )
}

/** From the day it was put up to the day it ended, with every taker between. */
function Life({ steps, now }: { steps: Step[]; now: number }) {
  const { quantity } = useDisplayPreferences()
  const left = steps.length - MOST_STEPS
  // The start and the end matter most, then whatever happened last.
  const shown: (Step | null)[] = left > 0 ? [steps[0], null, ...steps.slice(left + 1)] : steps
  return (
    <ol className={`${TILE} space-y-2.5`}>
      {shown.map((s, i) => (
        <li key={s?.key ?? 'more'} className="relative flex items-baseline gap-3">
          {i < shown.length - 1 && <span aria-hidden className="absolute top-4 left-[3px] h-full w-0.5 bg-zinc-700" />}
          <span aria-hidden className={`relative size-2 shrink-0 self-center rounded-full ${!s ? 'bg-zinc-700' : s.done ? 'bg-zinc-300' : 'border-[1.5px] border-zinc-400 bg-zinc-900'}`} />
          {s ? <>
            <span className="min-w-0 truncate">{s.what}{s.amount != null && ` ${quantity(s.amount)}`}{s.who !== undefined && <span className="text-zinc-400"> {s.what === 'Bought' ? 'from' : 'to'} {s.who ? <a href={`https://www.xcp.io/address/${s.who}`} target="_blank" rel="noopener noreferrer" className={LINK}>{formatAddress(s.who)}</a> : 'the pool'}</span>}</span>
            {s.time != null && <span className="ml-auto shrink-0 text-sm text-zinc-400">{s.time > now + 60 ? `in about ${age(now, s.time)}` : `${s.about ? 'about ' : ''}${day(s.time)}`}</span>}
          </> : <span className="text-zinc-400">{left} more</span>}
        </li>
      ))}
    </ol>
  )
}

/** One payment to an address running several dispensers sets them all off. */
function Bundle({ parts, total, usd }: { parts: Part[]; total: string | null; usd: string | null }) {
  const { quantity } = useDisplayPreferences()
  return (
    <div className={TILE}>
      <p className="flex items-baseline justify-between gap-4"><span className="text-xl font-semibold text-zinc-50">{total}</span>{usd && <span className="text-zinc-300">{usd} <span className="text-sm text-zinc-400">that day</span></span>}</p>
      <p className="mt-0.5 text-sm text-zinc-400">One payment for all of these, so none has a price of its own.</p>
      <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto">
        {parts.map((p) => (
          <li key={p.asset}><Link href={`/${encodeURIComponent(p.label)}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-zinc-800">
            <AssetArt asset={p.asset} className="size-8 rounded-lg" size={32} />
            <span className="min-w-0 flex-1 truncate font-medium">{p.label}</span><span className="text-zinc-300">{quantity(p.amount)}</span>
          </Link></li>
        ))}
      </ul>
    </div>
  )
}

/** What the form will be set up to do, so the button never promises an old price. */
function action(row: FeedRow, { plan }: Pick): string {
  if (plan.kind === 'order') return plan.side === 'buy' ? 'Buy this' : 'Sell to them'
  if (plan.kind === 'dispenser') return 'Buy this'
  return `${plan.kind === 'swap' && plan.give === row.asset ? 'Sell' : 'Buy'} now`
}
