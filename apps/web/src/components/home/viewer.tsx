'use client'

import { useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { AssetArt, Digits, LiveDot } from '@/components/home/live-table'
import { useHomeTrade, type Pick } from '@/components/home/trade-state'
import { useOffers, type Deal, type Offer } from '@/components/home/use-offers'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useCard } from '@/lib/hooks/useCard'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useAssetTrades } from '@/lib/hooks/useAssetTrades'
import { useRateThen } from '@/lib/hooks/useRateThen'
import { useTradingMempool } from '@/lib/hooks/useMempool'
import { useHolders } from '@/lib/hooks/useHolders'
import { useNow } from '@/lib/hooks/useNow'
import { meetsPrice } from '@/lib/expected-match'
import { mempoolRows } from '@/lib/live-feed'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { age } from '@/lib/age'
import { XCP_IMG_BASE } from '@/utils/constants'
import { formatAddress } from '@/utils/format-address'

/** The asset a pick is about: whichever side of it is not the money. */
export function pickedAsset({ plan }: Pick): { asset: string; label: string } {
  if (plan.kind !== 'swap') return { asset: plan.asset, label: plan.label }
  return plan.give === 'XCP' ? { asset: plan.get, label: plan.getLabel } : { asset: plan.give, label: plan.giveLabel }
}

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
    <div className="grid min-w-0 grid-cols-1 sm:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <Stage key={asset} asset={asset} label={label} className="h-80 sm:h-auto sm:min-h-[30rem]" />
      <div className="min-w-0 px-5 pb-6 pt-1 sm:py-5 sm:pl-2 sm:pr-6">
        <div className="mb-3 flex items-center justify-between gap-3 sm:mb-4">
          <Back page={page} />
          <Controls />
        </div>
        <Name label={label} page={page} />
        <Origin asset={asset} />
        <Stats asset={asset} deal={deal} />
        <Notes pick={pick} />
        <OfferList offers={offers} loading={loading} page={page} className="mt-5" />
        <Onward asset={asset} label={label} page={page} />
      </div>
    </div>
  )
}

/** The set it belongs to, its number there, and who made it; for everything else, who issued it, which a copycat cannot fake. */
function Origin({ asset }: { asset: string }) {
  const { card, isLoading } = useCard(asset)
  const { info } = useAssetInfo(asset)
  const number = card && [card.series != null && `series ${card.series}`, card.card != null && `card ${card.card}`].filter(Boolean).join(', ')
  return (
    <p className={`mt-1.5 text-zinc-300 ${isLoading ? 'min-h-12' : 'min-h-6'}`}>
      {card ? (
        <>
          <a href={`https://digirare.com/x/${card.collection}`} target="_blank" rel="noopener noreferrer" className="font-medium text-zinc-100 underline-offset-4 hover:underline">{card.collection_name ?? card.collection}</a>
          {number && ` ${number}`}{card.artist && <span className="block">by {card.artist}</span>}
        </>
      ) : !isLoading && info?.issuer && (
        <>Issued by <a href={`https://www.xcp.io/address/${info.issuer}`} target="_blank" rel="noopener noreferrer" className="font-medium text-zinc-100 underline-offset-4 hover:underline">{formatAddress(info.issuer)}</a></>
      )}
    </p>
  )
}

/** What a collector asks first: how rare, how widely held, how old, and what the last one went for. */
function Stats({ asset, deal }: { asset: string; deal: Deal | null }) {
  const { info, isLoading: infoLoading } = useAssetInfo(asset)
  const { total: holders, isLoading: holdersLoading } = useHolders(asset)
  const { trades, isLoading } = useAssetTrades(asset, 'all', 200)
  const { quantity, price, money } = useDisplayPreferences()
  const rateThen = useRateThen()
  const now = useNow()
  // Swapped for a card, XCP is the money, and the card's price in reverse says nothing about XCP.
  const last = asset === 'XCP' ? trades.find((t) => t.quote_asset === 'BTC') : trades[0]
  const sold = deal?.price ?? (last && price(last.price, last.quote_asset))
  const rate = last && !deal?.price && rateThen(last.block_time, last.quote_asset)
  const since = info?.first_issuance_block_time
  return (
    <dl className="mt-4 grid grid-cols-[auto_auto_1fr] gap-x-7 gap-y-3 tabular-nums">
      <Stat name={info && !info.locked ? 'Supply so far' : 'Supply'}>{info ? quantity(info.supply_normalized) : !infoLoading && '–'}</Stat>
      <Stat name="Holders">{holders > 0 ? quantity(holders) : !holdersLoading && '–'}</Stat>
      <Stat name="Issued">{since ? new Date(since * 1000).getUTCFullYear() : !infoLoading && '–'}</Stat>
      {/* Only trades made on the chain are known here; cards also change hands on Emblem, Telegram and so on. */}
      <Stat name={deal?.price ? <Waiting>Selling now, {age(deal.since, now)}</Waiting> : last && now > 0 ? `Last DEX sale, ${age(last.block_time, now)} ago` : 'Last DEX sale'} wide>
        {sold ? <><Digits>{sold.number}</Digits> <span className="text-base font-medium text-zinc-400">{sold.unit}{rate ? `, ${money(last.price * rate, true)} then` : ''}</span></> : !isLoading && 'None yet'}
      </Stat>
    </dl>
  )
}

function Stat({ name, wide = false, children }: { name: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? 'col-span-full' : ''}>
      <dt className="text-sm text-zinc-400">{name}</dt>
      <dd className="min-h-7 truncate text-xl font-semibold tracking-[-0.02em] text-zinc-50">{children}</dd>
    </div>
  )
}

function Name({ label, page }: { label: string; page?: boolean }) {
  const As = page ? 'h1' : 'h2'
  return <As className={`break-words font-semibold leading-[1.05] tracking-[-0.035em] text-zinc-50 ${label.length > 12 ? 'text-3xl' : 'text-4xl sm:text-[2.75rem]'}`}>{label}</As>
}

/** The list each kind of offer is found in. A pool has a line among the orders. */
const TAB = { order: 'Orders', dispenser: 'Dispensers', buy: 'Dispensers', vend: 'Dispensers', swap: 'Orders' } as const

const VERB = { Buy: 'text-green-400', Sell: 'text-red-400' } as const

/** Choosing one sets the form up beside it, and the chosen one stays lit. */
function OfferList({ offers, loading, page, className }: { offers: Offer[]; loading: boolean; page?: boolean; className: string }) {
  const trade = useHomeTrade()
  const now = useNow()
  // On the asset's own page the offer is somewhere in the lists below; the homepage's lists are about everything.
  const take = (p: Pick) => trade?.use(page ? { ...p, tab: TAB[p.plan.kind] } : p)
  if (offers.length === 0) {
    return (
      <p className={`min-h-16 text-zinc-400 ${className}`}>
        {loading ? 'Finding offers…' : trade?.opened?.waiting && trade.opened.price
          ? <>{trade.opened.summary} <span className="whitespace-nowrap text-zinc-200">{trade.opened.price.number} {trade.opened.price.unit}</span>. Nothing else is open yet.</>
          : 'Nothing is open right now. Set your own price under Limit.'}
      </p>
    )
  }
  return (
    <ul className={`grid grid-cols-1 gap-1.5 ${className}`}>
      {offers.map((o) => (
        <li key={o.verb}>
          <button
            type="button"
            aria-pressed={o.chosen}
            onClick={() => take(o.pick)}
            className={`w-full rounded-2xl px-4 py-2 text-left tabular-nums ring-1 transition-colors ${o.chosen ? 'bg-zinc-800 ring-zinc-500' : 'bg-zinc-800/50 ring-transparent enabled:hover:bg-zinc-800'}`}
          >
            <span className="flex items-baseline justify-between gap-3">
              <span className={`font-semibold ${VERB[o.verb]}`}>{o.verb}</span>
              {o.waiting !== undefined ? <Waiting ring>Listing {age(o.waiting, now)}</Waiting> : <span className="truncate text-sm text-zinc-400">{o.from}</span>}
            </span>
            {o.price ? <Price offer={o.price} /> : <span className="block text-xl font-semibold tracking-[-0.01em] text-zinc-50">{o.verb === 'Buy' ? 'Make an offer' : 'Set your price'}</span>}
            {o.taking && <Taken offer={o} />}
          </button>
          {o.arriving && (
            <button
              type="button"
              aria-pressed={o.arriving.chosen}
              onClick={() => take(o.arriving!.pick)}
              className={`mt-1.5 flex w-full items-baseline justify-between gap-3 rounded-2xl px-4 py-2.5 text-left tabular-nums ring-1 transition-colors ${o.arriving.chosen ? 'bg-zinc-800 ring-zinc-500' : 'ring-zinc-800 hover:bg-zinc-800/50'}`}
            >
              <span className="min-w-0 truncate font-medium text-zinc-100"><Digits>{o.arriving.pick.price?.number ?? ''}</Digits> <span className="text-sm text-zinc-400">{o.arriving.pick.price?.unit}</span></span>
              <Waiting ring>{o.verb === 'Buy' ? 'Cheaper' : 'Higher'}, listing {age(o.arriving.since, now)}</Waiting>
            </button>
          )}
        </li>
      ))}
    </ul>
  )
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

function Price({ offer }: { offer: NonNullable<Offer['price']> }) {
  return (
    <span className="flex items-baseline justify-between gap-x-3">
      <span className="truncate text-xl font-semibold tracking-[-0.01em] text-zinc-50">
        <Digits>{offer.number}</Digits> <span className="text-sm font-medium text-zinc-400">{offer.unit}</span>
      </span>
      <span className="text-zinc-300">{offer.money}</span>
    </span>
  )
}

/** The way out: to the front page, or back to it from a row picked there. */
function Back({ page }: { page?: boolean }) {
  const trade = useHomeTrade()
  const look = '-ml-1 inline-flex h-11 items-center gap-1.5 pr-3 font-medium text-zinc-300 transition-colors hover:text-zinc-50'
  const arrow = <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M13 8H3m4.5-4.5L3 8l4.5 4.5" /></svg>
  return page
    ? <Link href="/" className={look}>{arrow}Home</Link>
    : <button type="button" onClick={() => trade?.close()} className={look}>{arrow}Back</button>
}

/** Moving along the list the pick came from. */
function Controls() {
  const trade = useHomeTrade()
  if (!trade?.pick || !trade.place || trade.place.of < 2) return null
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

/** The next thing to do with it: its own page from the front page, and from there its pool, where it has one. */
function Onward({ asset, label, page }: { asset: string; label: string; page?: boolean }) {
  const { preferred: pool } = useAssetPoolVenue(page && asset !== 'XCP' ? asset : null)
  const link = 'flex h-11 flex-1 items-center justify-center rounded-2xl font-medium text-zinc-300 ring-1 ring-inset ring-zinc-800 transition-colors hover:bg-zinc-800/50 hover:text-zinc-50'
  if (page && !pool) return null
  return (
    <div className="mt-1.5 flex gap-1.5">
      {page ? (
        pool && <Link href={`/liquidity/deposit/${encodeURIComponent(asset)}/${encodeURIComponent(pool.counter_asset)}`} className={link}>Add liquidity</Link>
      ) : (
        <>
          <Link href={`/${encodeURIComponent(label)}`} className={link}>Open full page</Link>
          <button type="button" onClick={() => document.getElementById('activity')?.scrollIntoView({ block: 'start', behavior: 'smooth' })} className={`${link} lg:hidden`}>Back to list</button>
        </>
      )}
    </div>
  )
}

/** The picture. Opens larger on a click. */
function Stage({ asset, label, className }: { asset: string; label: string; className: string }) {
  const [broken, setBroken] = useState(false)
  /** Many early assets only ever had a 48-pixel icon, which turns to mush stretched across the stage. */
  const [tiny, setTiny] = useState(false)
  const large = useRef<HTMLDialogElement>(null)
  const src = `${XCP_IMG_BASE}/full/${asset}`
  const frame = `relative flex items-center justify-center ${className}`
  if (broken || asset === 'BTC') return <div className={frame}><AssetArt asset={asset} className="size-32 rounded-3xl sm:size-48" size={192} /></div>
  return (
    <>
      <button type="button" aria-label={`Enlarge ${label}`} onClick={() => large.current?.showModal()} className={`${frame} cursor-zoom-in`}>
        <span className={`absolute transition duration-300 starting:scale-95 starting:opacity-0 motion-reduce:transition-none ${tiny ? 'size-40' : 'inset-x-3 inset-y-4 sm:inset-6'}`}>
          <Image
            src={src} alt={label} fill unoptimized sizes="400px"
            onError={() => setBroken(true)}
            onLoad={(e) => setTiny(e.currentTarget.naturalWidth < 128)}
            className={`object-contain drop-shadow-2xl ${tiny ? '[image-rendering:pixelated]' : ''}`}
          />
        </span>
      </button>
      <dialog ref={large} aria-label={label} onClick={() => large.current?.close()} className="m-auto h-[92dvh] w-[92vw] cursor-zoom-out bg-transparent outline-none backdrop:bg-black/85">
        <Image src={src} alt={label} fill unoptimized sizes="92vw" loading="lazy" className="object-contain" />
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
    return ahead && <Note>Someone else has an order waiting that may fill this first. If it does, yours stays open until it fills, expires or you cancel it.</Note>
  }
  if (plan?.kind !== 'dispenser' || isLoading) return null
  const inStock = dispensers.filter((d) => Number(d.give_remaining) > 0)
  if (inStock.length === 0 || inStock.some((d) => d.source === plan.address)) return null
  return <Note>That dispenser is sold out or closed. The form has the cheapest one still open.</Note>
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-pretty rounded-2xl bg-amber-400/15 px-4 py-3 text-sm text-amber-200">{children}</p>
}
