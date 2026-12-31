'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { AssetArt, Digits, LiveDot } from '@/components/home/live-table'
import { useHomeTrade, type Pick } from '@/components/home/trade-state'
import { useOffers, type Deal, type Offer } from '@/components/home/use-offers'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useBalance } from '@/lib/hooks/useBalance'
import { useCard } from '@/lib/hooks/useCard'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useAssetTrades } from '@/lib/hooks/useAssetTrades'
import { useRateThen } from '@/lib/hooks/useRateThen'
import { useTradingMempool } from '@/lib/hooks/useMempool'
import { useHolders } from '@/lib/hooks/useHolders'
import { useNow } from '@/lib/hooks/useNow'
import { useWallet } from '@/lib/wallet/wallet-context'
import { meetsPrice } from '@/lib/expected-match'
import { mempoolRows } from '@/lib/live-feed'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { age } from '@/lib/age'
import { plainDescription } from '@/lib/plain-description'
import { XCP_IMG_BASE } from '@/utils/constants'
import { formatAddress } from '@/utils/format-address'

interface ViewerProps {
  asset: string
  label: string
  pick: Pick | null
  /** Standing on the asset's own page, where there may be no pick at all. */
  page?: boolean
}

/**
 * One asset at a size worth looking at, and every way to trade it, each a tap
 * from the form.
 */
export function Viewer({ asset, label, pick, page }: ViewerProps) {
  const { offers, loading, deal } = useOffers(asset, label, pick)
  return (
    <div className="grid min-w-0 grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
      <Stage key={asset} asset={asset} label={label} className="h-64 sm:h-auto sm:min-h-[30rem]" />
      <div className="min-w-0 px-5 pb-6 pt-1 sm:py-5 sm:pl-2 sm:pr-6">
        {/* As tall as the Buy and Sell bar beside it, so the two sit on one line. */}
        <div className="mb-3 flex items-center justify-between gap-3 sm:mb-2 sm:min-h-[3.25rem]">
          <Back page={page} />
          <Controls />
        </div>
        <Name label={label} page={page} />
        <Origin asset={asset} />
        {page && <About asset={asset} lines={2} />}
        <Facts asset={asset} />
        <LastSale asset={asset} deal={deal} />
        {page && <Notes pick={pick} />}
        <div className="mt-4 space-y-0.5 rounded-2xl bg-zinc-800/50 p-1 tabular-nums">
          <OfferList asset={asset} offers={offers} loading={loading} page={page} />
        </div>
        {/* On the homepage one asset follows another, so what only some of them have goes last, where it moves nothing. */}
        {!page && <Notes pick={pick} />}
        <Onward asset={asset} label={label} page={page} />
        {!page && <About asset={asset} lines={1} />}
      </div>
    </div>
  )
}

/** The set it belongs to, its number there, and who made it; for everything else, who issued it, which a copycat cannot fake. */
function Origin({ asset }: { asset: string }) {
  const { card, isLoading } = useCard(asset)
  const { info } = useAssetInfo(asset)
  const number = card && [card.series != null && `Series ${card.series}`, card.card != null && `Card ${card.card}`].filter(Boolean).join(', ')
  // XCP belongs to nobody, so what it is goes here instead.
  const nobody = !isLoading && !card && info != null && !info.issuer
  const link = 'rounded-full bg-zinc-800 px-3 py-1 font-medium text-zinc-100 transition-colors hover:bg-zinc-700'
  return (
      <p className="mt-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1.5 text-[15px] text-zinc-300 sm:flex-nowrap">
        {nobody ? <span>{info && plainDescription(info.description, asset)}</span> : card ? (
          <>
            <a href={`https://digirare.com/x/${card.collection}`} target="_blank" rel="noopener noreferrer" className={`shrink-0 ${link}`}>{card.collection_name ?? card.collection}</a>
            {number && <span className="shrink-0">{number}</span>}
            {card.artist && <span title={card.artist} className="min-w-0 truncate">by <span className="font-medium text-zinc-100">{card.artist}</span></span>}
          </>
        ) : !isLoading && info?.issuer && (
          <>Issued by <a href={`https://www.xcp.io/address/${info.issuer}`} target="_blank" rel="noopener noreferrer" className={`-ml-1 ${link}`}>{formatAddress(info.issuer)}</a></>
        )}
      </p>
  )
}

/** What its issuer wrote on it. */
function About({ asset, lines }: { asset: string; lines: 1 | 2 }) {
  const { info } = useAssetInfo(asset)
  const about = info?.issuer ? plainDescription(info.description, asset) : null
  return about && <p className="mt-2.5 text-pretty text-[15px] leading-snug text-zinc-300"><Clamped lines={lines} long={about.length > lines * 40}>“{about}”</Clamped></p>
}

/** What a collector asks first: how rare, how widely held, how old. */
function Facts({ asset }: { asset: string }) {
  const { info, isLoading: infoLoading } = useAssetInfo(asset)
  const { total: holders, isLoading: holdersLoading } = useHolders(asset)
  const { quantity } = useDisplayPreferences()
  const since = info?.first_issuance_block_time
  return (
    <dl className="mt-4 grid grid-cols-[1.25fr_1fr_1fr] divide-x divide-zinc-800 border-y border-zinc-800 py-3 tabular-nums">
      <Fact name={info && !info.locked ? 'Supply so far' : 'Supply'}>{info ? quantity(info.supply_normalized).replace(/[.,]00(?=[KMBT]$)/, '') : !infoLoading && '–'}</Fact>
      <Fact name="Holders">{holders > 0 ? quantity(holders) : !holdersLoading && '–'}</Fact>
      <Fact name="Issued">{since ? new Date(since * 1000).getUTCFullYear() : !infoLoading && '–'}</Fact>
    </dl>
  )
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col-reverse px-3 first:pl-0 sm:px-4">
      <dt className="text-sm text-zinc-400">{name}</dt>
      <dd className="min-h-7 truncate text-xl font-semibold tracking-[-0.02em] text-zinc-50">{children}</dd>
    </div>
  )
}

/** What one last went for, or is going for this minute. A fact like the ones above it, and kept apart from the prices to act on. */
function LastSale({ asset, deal }: { asset: string; deal: Deal | null }) {
  const { trades, isLoading } = useAssetTrades(asset, 'all', 200)
  const { price, money } = useDisplayPreferences()
  const rateThen = useRateThen()
  const now = useNow()
  // A payment that bought several things has no price for any one of them.
  // Swapped for a card, XCP is the money, and the card's price in reverse says nothing about XCP.
  const last = asset === 'XCP' ? trades.find((t) => t.quote_asset === 'BTC') : trades.find((t) => (t.payment_asset_count ?? 1) <= 1)
  const sold = deal?.price ?? (last && price(last.price, last.quote_asset))
  const rate = last && !deal?.price && rateThen(last.block_time, last.quote_asset)
  return (
    <p className="flex min-h-[4.5rem] flex-col justify-center gap-x-4 border-b border-zinc-800 py-2.5 tabular-nums sm:min-h-12 sm:flex-row sm:items-center sm:justify-between">
      {/* Only trades made on the chain are known here; cards also change hands on Emblem, Telegram and so on. */}
      {deal?.price ? <Waiting>Selling now, {age(deal.since, now)}</Waiting> : <span className="text-sm text-zinc-400">Last DEX sale{last && now > 0 && `, ${age(last.block_time, now)} ago`}</span>}
      {sold ? (
        <span className="min-w-0 truncate font-semibold text-zinc-50">
          <Digits>{sold.number}</Digits> <span className="text-sm font-medium text-zinc-300">{sold.unit}</span>
          {rate ? <span title="What it was worth when it sold" className="ml-2.5 text-[15px] font-normal text-zinc-300">{money(last.price * rate, true)}</span> : ''}
        </span>
      ) : !isLoading && <span className="font-medium text-zinc-400">None yet</span>}
    </p>
  )
}

/** Rounded to sit inside the box's own corners, so its highlight and outline run unbroken all the way round. */
const ROW = 'flex min-h-[5.5rem] w-full items-center gap-4 rounded-xl px-3 py-2 text-left sm:min-h-16'

function Label({ children }: { children: React.ReactNode }) {
  return <span className="block shrink-0 text-sm text-zinc-400">{children}</span>
}

function Nothing({ children }: { children: React.ReactNode }) {
  return <span className="block min-h-7 text-xl font-semibold tracking-[-0.01em] text-zinc-500">{children}</span>
}

/** Text that may run long: cut to a few lines, and all of it on a click. */
function Clamped({ lines, long, children }: { lines: 1 | 2 | 3; long: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  if (!long) return children
  return <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`w-full text-left [overflow-wrap:anywhere] ${open ? '' : ['', 'line-clamp-1', 'line-clamp-2', 'line-clamp-3'][lines]}`}>{children}</button>
}

function Name({ label, page }: { label: string; page?: boolean }) {
  const As = page ? 'h1' : 'h2'
  return <As className={`flex min-h-[2.9rem] flex-col justify-center break-words font-semibold leading-[1.05] tracking-[-0.035em] text-zinc-50 ${label.length > 40 ? 'text-xl leading-tight' : label.length > 17 ? 'text-[1.6rem] sm:text-3xl' : label.length > 12 ? 'text-3xl' : 'text-4xl sm:text-[2.75rem]'}`}>
    {/* A long subasset breaks after a dot or an underscore, not in the middle of a word. They run to 250 characters. */}
    <Clamped lines={3} long={label.length > 80}><span>{label.split(/(?<=[._])/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</span></Clamped>
  </As>
}

/** The list each kind of offer is found in. A pool has a line among the orders. */
const TAB = { order: 'Orders', dispenser: 'Dispensers', buy: 'Dispensers', vend: 'Dispensers', swap: 'Orders' } as const

/** Quiet until it is the one in the form, then lit. */
const VERB = {
  Buy: { rest: 'bg-green-400/15 text-green-400 group-enabled:group-hover:bg-green-400/25', chosen: 'bg-green-400 text-zinc-950' },
  Sell: { rest: 'bg-red-400/15 text-red-400 group-enabled:group-hover:bg-red-400/25', chosen: 'bg-red-400 text-zinc-950' },
} as const

/** Choosing one sets the form up beside it, and the chosen one stays lit. */
function OfferList({ asset, offers, loading, page }: { asset: string; offers: Offer[]; loading: boolean; page?: boolean }) {
  const trade = useHomeTrade()
  const now = useNow()
  // On the asset's own page the offer is somewhere in the lists below; the homepage's lists are about everything.
  const take = (p: Pick) => trade?.use(page ? { ...p, tab: TAB[p.plan.kind] } : p)
  // Each keeps its place while the other is still on its way. XCP can only be bought.
  return (asset === 'XCP' ? ['Buy'] as const : ['Buy', 'Sell'] as const).map((verb) => {
    const o = offers.find((each) => each.verb === verb)
    return !o ? <div key={verb} aria-busy={loading}><div className={ROW} /></div> : (
      <div key={verb}>
        <button type="button" aria-pressed={o.chosen} onClick={() => take(o.pick)} className={`group ${ROW} transition-colors enabled:hover:bg-zinc-800/60`}>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-baseline gap-2">
              <Label>{o.verb === 'Buy' ? 'Floor price' : 'Best offer'}</Label>
              {o.waiting !== undefined ? <Waiting ring>Listing {age(o.waiting, now)}</Waiting> : o.note && <span className="truncate text-sm text-zinc-500">{o.note}</span>}
            </span>
            {o.price ? <Price {...o.price} /> : <Nothing>None</Nothing>}
            {o.taking && <Taken offer={o} />}
          </span>
          <span className={`flex h-10 min-w-20 shrink-0 items-center justify-center rounded-full px-4 font-semibold transition-colors ${VERB[o.verb][o.chosen ? 'chosen' : 'rest']}`}>{o.verb}</span>
        </button>
        {o.arriving && (
          <button
            type="button"
            aria-pressed={o.arriving.chosen}
            onClick={() => take(o.arriving!.pick)}
            className={`flex w-full items-baseline justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${o.arriving.chosen ? 'bg-zinc-800' : 'hover:bg-zinc-800/60'}`}
          >
            <span className="min-w-0 truncate font-medium text-zinc-100"><Digits>{o.arriving.pick.price?.number ?? ''}</Digits> <span className="text-sm text-zinc-400">{o.arriving.pick.price?.unit}</span></span>
            <Waiting ring>{o.verb === 'Buy' ? 'Cheaper' : 'Higher'}, listing {age(o.arriving.since, now)}</Waiting>
          </button>
        )}
      </div>
    )
  })
}

/** Something that has not happened yet: a full dot when it is about to trade, a ring when it is only joining the queue. */
function Waiting({ ring, children }: { ring?: boolean; children: React.ReactNode }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm text-amber-400">
      {ring ? <span aria-hidden className="size-2 rounded-full border-[1.5px] border-amber-400" /> : <LiveDot />}
      <span>{children}</span>
    </span>
  )
}

/** That others are already after this offer, and what that leaves. */
function Taken({ offer: { verb, taking } }: { offer: Offer }) {
  const { quantity } = useDisplayPreferences()
  if (!taking) return null
  const { count, claimed, all, left, pool, next } = taking
  const then = all && next && <span className="text-zinc-400">Next is <span className="text-zinc-200">{next.number}</span> {next.unit}</span>
  return (
    <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
      <Waiting>
        {pool ? `${count} ${count === 1 ? 'trade' : 'trades'} waiting, price may ${verb === 'Buy' ? 'rise' : 'fall'}`
          : all ? 'Being taken now'
            : claimed != null && left ? `${quantity(claimed)} being taken now, ${quantity(left)} left` : 'Someone is taking from this now'}
      </Waiting>
      {then && <span className="text-sm">{then}</span>}
    </span>
  )
}

function Price({ number, unit, money }: { number: string; unit: string; money?: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-x-2.5 sm:flex-row sm:items-baseline">
      <span className="truncate text-xl font-semibold tracking-[-0.01em] text-zinc-50">
        <Digits>{number}</Digits> <span className="text-sm font-medium text-zinc-300">{unit}</span>
      </span>
      {money && <span className="text-[15px] text-zinc-300">{money}</span>}
    </span>
  )
}

/** The way out: to the front page, or back to it from a row picked there. */
function Back({ page }: { page?: boolean }) {
  const trade = useHomeTrade()
  const out = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Escape belongs to whatever is open on top, or to the field being typed in.
    const leave = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.target instanceof HTMLInputElement || document.querySelector('[role=dialog], dialog[open]')) return
      out.current?.click()
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [])
  const look = '-ml-1 inline-flex h-11 items-center gap-1.5 pr-3 font-medium text-zinc-300 transition-colors hover:text-zinc-50'
  const arrow = <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M13 8H3m4.5-4.5L3 8l4.5 4.5" /></svg>
  return page
    ? <Link href="/" className={look}>{arrow}Home</Link>
    : <button ref={out} type="button" onClick={() => {
      trade?.close()
      // The step the viewer added comes off with it.
      if (window.location.pathname !== '/') window.history.back()
    }} className={look}>{arrow}Back</button>
}

/** Moving along the list the pick came from. */
function Controls() {
  const trade = useHomeTrade()
  if (!trade?.opened || !trade.place || trade.place.of < 2) return null
  return (
    <div className="-mr-2 flex h-11 shrink-0 items-center justify-end">
      <Round label="Previous" onClick={trade.previous} path="M10 3L5 8l5 5" />
      <span className="min-w-14 text-center text-sm tabular-nums text-zinc-400">{trade.place.at} of {trade.place.of}</span>
      <Round label="Next" onClick={trade.next} path="M6 3l5 5-5 5" />
    </div>
  )
}

function Round({ label, onClick, path }: { label: string; onClick?: (() => void) | null; path: string }) {
  return (
    <button type="button" aria-label={label} disabled={!onClick} onClick={() => onClick?.()} className="flex size-11 items-center justify-center rounded-full text-zinc-300 transition-colors enabled:hover:bg-white/10 enabled:hover:text-zinc-50 disabled:text-zinc-600">
      <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
    </button>
  )
}

/** The next thing to do with it: its own page from the front page, its pool where it has one, and how many of it are yours. */
function Onward({ asset, label, page }: { asset: string; label: string; page?: boolean }) {
  const { preferred: pool } = useAssetPoolVenue(page && asset !== 'XCP' ? asset : null)
  const { address } = useWallet()
  const { balance } = useBalance(address, asset === 'BTC' ? null : asset)
  const { quantity } = useDisplayPreferences()
  const link = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-zinc-800 px-4 font-medium text-zinc-100 transition-colors hover:bg-zinc-700'
  const owned = balance != null && balance > 0
  if (page && !pool && !owned) return null
  return (
    <div className="mt-4 flex min-h-10 flex-wrap items-center gap-2">
      {!page && <Link href={`/${encodeURIComponent(label)}`} className={link}>Full page<Icon path="M6 3.5h6.5V10M12.5 3.5l-9 9" /></Link>}
      {pool && <Link href={`/liquidity/deposit/${encodeURIComponent(asset)}/${encodeURIComponent(pool.counter_asset)}`} className={link}>Add liquidity</Link>}
      {!page && <button type="button" onClick={() => document.getElementById('activity')?.scrollIntoView({ block: 'start', behavior: 'smooth' })} className={`${link} lg:hidden`}>Back to list</button>}
      {owned && <span className="px-2 tabular-nums text-zinc-400">You own <span className="font-semibold text-zinc-50">{quantity(balance)}</span></span>}
    </div>
  )
}

function Icon({ path }: { path: string }) {
  return <svg aria-hidden viewBox="0 0 16 16" className="size-4 text-zinc-400" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
}

/** The picture. Opens larger on a click. */
function Stage({ asset, label, className }: { asset: string; label: string; className: string }) {
  const [broken, setBroken] = useState(false)
  /** Many early assets only ever had a 48-pixel icon, which turns to mush stretched across the stage. */
  const [tiny, setTiny] = useState(false)
  /** A card stands from the top line; anything as wide as it is tall sits in the middle. */
  const [tall, setTall] = useState(false)
  /** Some cards are films, which a picture cannot show. Theirs is a still, and the film plays when it is opened. */
  const [film, setFilm] = useState(false)
  const [playing, setPlaying] = useState(false)
  const large = useRef<HTMLDialogElement>(null)
  const whole = `${XCP_IMG_BASE}/full/${asset}`
  const still = `${whole}?image=1`
  // The CDN's own smaller copy, moving pictures included. The original waits for the larger view.
  const src = film ? still : `${XCP_IMG_BASE}/card/${asset}`
  const frame = `relative flex items-center justify-center ${className}`
  if (asset === 'BTC') return <div className={frame}><AssetArt asset={asset} className="size-32 rounded-3xl sm:size-48" size={192} /></div>
  if (broken) return <div className={frame}><span aria-hidden className="flex size-32 items-center justify-center rounded-3xl bg-zinc-800 text-5xl font-semibold tracking-[-0.03em] text-zinc-500 sm:size-48 sm:text-7xl">{label.slice(0, 2)}</span></div>
  return (
    <>
      <button type="button" aria-label={`${film ? 'Play' : 'Enlarge'} ${label}`} onClick={() => { large.current?.showModal(); setPlaying(film) }} className={`group ${frame} ${film ? 'cursor-pointer' : 'cursor-zoom-in'}`}>
        <span className={`absolute transition duration-300 starting:scale-95 starting:opacity-0 motion-reduce:transition-none ${tiny ? 'size-40' : 'inset-x-3 inset-y-4 sm:inset-5'}`}>
          <Image
            key={src} src={src} alt={label} fill unoptimized sizes="400px"
            onError={() => (film ? setBroken : setFilm)(true)}
            onLoad={({ currentTarget: { naturalWidth: w, naturalHeight: h } }) => { setTiny(w < 128); setTall(w >= 128 && h > w * 1.1) }}
            className={`object-contain drop-shadow-2xl ${tall ? 'sm:object-top' : ''} ${tiny ? '[image-rendering:pixelated]' : ''}`}
          />
        </span>
        {film && (
          <span aria-hidden className="absolute flex size-14 items-center justify-center rounded-full bg-zinc-950/80 text-zinc-50 transition-transform group-hover:scale-105">
            <svg viewBox="0 0 24 24" className="ml-1 size-6" fill="currentColor"><path d="M7 4.5v15l12-7.5z" /></svg>
          </span>
        )}
      </button>
      <dialog ref={large} aria-label={label} onClick={() => large.current?.close()} onClose={() => setPlaying(false)} className="m-auto h-[92dvh] w-[92vw] cursor-zoom-out bg-transparent outline-none backdrop:bg-black/85">
        {film ? playing && <video src={whole} poster={still} controls autoPlay loop playsInline onClick={(e) => e.stopPropagation()} className="size-full object-contain" />
          : <Image src={whole} alt={label} fill unoptimized sizes="92vw" loading="lazy" className="object-contain" />}
      </dialog>
    </>
  )
}

/** Things worth knowing before taking this particular offer. */
function Notes({ pick }: { pick: Pick | null }) {
  const plan = pick?.plan
  const { dispensers, isLoading } = useAssetDispensers(plan?.kind === 'dispenser' ? plan.asset : '', 200)
  const { entries } = useTradingMempool()
  if (plan?.kind === 'order') {
    // Only one that would accept this price is in the way.
    const ahead = plan.price !== '' && mempoolRows(entries).some((r) => r.kind === 'order' && r.tone === plan.side && r.asset === plan.asset && r.paid?.asset === plan.quote && meetsPrice(r, Number(plan.price)))
    return ahead && <Note>Someone ahead may fill this first</Note>
  }
  if (plan?.kind !== 'dispenser' || isLoading) return null
  const inStock = dispensers.filter((d) => Number(d.give_remaining) > 0)
  if (inStock.length === 0 || inStock.some((d) => d.source === plan.address)) return null
  return <Note>That one is gone. This is the cheapest.</Note>
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-pretty rounded-2xl bg-amber-400/15 px-4 py-3 text-sm text-amber-200">{children}</p>
}
