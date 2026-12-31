'use client'

import { useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { AssetArt, Digits } from '@/components/home/live-table'
import { useHomeTrade, type Pick } from '@/components/home/trade-state'
import { same, useOffers, type Offer } from '@/components/home/use-offers'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useCard } from '@/lib/hooks/useCard'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetTrades } from '@/lib/hooks/useAssetTrades'
import { useTradingMempool } from '@/lib/hooks/useMempool'
import { useHolders } from '@/lib/hooks/useHolders'
import { useNow } from '@/lib/hooks/useNow'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { age } from '@/lib/age'
import { isPool } from '@/lib/pool-offers'
import { XCP_IMG_BASE } from '@/utils/constants'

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
  return (
    <div className="grid min-w-0 grid-cols-1 sm:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <Stage key={asset} asset={asset} label={label} className="h-80 sm:h-auto sm:min-h-[30rem]" />
      <div className="flex min-w-0 flex-col px-5 pb-5 pt-1 sm:py-5 sm:pl-2 sm:pr-6">
        <div className="flex items-center justify-between gap-3">
          <Onward asset={asset} label={label} page={page} />
          <Controls pick={pick} label={label} page={page} />
        </div>
        <div className="flex flex-1 flex-col pb-1 pt-3 sm:pt-4">
          <Name label={label} page={page} />
          <Origin asset={asset} />
          <Stats asset={asset} />
          <Notes pick={pick} />
          <OfferList asset={asset} label={label} pick={pick} page={page} className="mt-5" />
        </div>
      </div>
    </div>
  )
}

/** The set it belongs to, its number there, and who made it. */
function Origin({ asset }: { asset: string }) {
  const { card, isLoading } = useCard(asset)
  const number = card && [card.series != null && `series ${card.series}`, card.card != null && `card ${card.card}`].filter(Boolean).join(', ')
  return (
    <p className="mt-1.5 min-h-12 text-zinc-300">
      {card ? (
        <>
          <a href={`https://digirare.com/x/${card.collection}`} target="_blank" rel="noopener noreferrer" className="font-medium text-zinc-100 underline-offset-4 hover:underline">{card.collection_name ?? card.collection}</a>
          {number && ` ${number}`}{card.artist && <span className="block">by {card.artist}</span>}
        </>
      ) : !isLoading && 'Counterparty token'}
    </p>
  )
}

/** What a collector asks first: how rare, how widely held, how old, and what the last one went for. */
function Stats({ asset }: { asset: string }) {
  const { info } = useAssetInfo(asset)
  const { total: holders } = useHolders(asset)
  const { trades, isLoading } = useAssetTrades(asset, 'all', 200)
  const { quantity, price } = useDisplayPreferences()
  const now = useNow()
  // Swapped for a card, XCP is the money, and the card's price in reverse says nothing about XCP.
  const last = asset === 'XCP' ? trades.find((t) => t.quote_asset === 'BTC') : trades[0]
  const sold = last && price(last.price, last.quote_asset)
  const since = info?.first_issuance_block_time
  return (
    <dl className="mt-4 grid grid-cols-[auto_auto_1fr] gap-x-7 gap-y-3 tabular-nums">
      <Stat name={info && !info.locked ? 'Supply so far' : 'Supply'}>{info && quantity(info.supply_normalized)}</Stat>
      <Stat name="Holders">{holders > 0 && quantity(holders)}</Stat>
      <Stat name="Issued">{since && new Date(since * 1000).getUTCFullYear()}</Stat>
      {/* Only trades made on the chain are known here; cards also change hands on Emblem, Telegram and so on. */}
      <Stat name={last && now > 0 ? `Last DEX sale, ${age(last.block_time, now)} ago` : 'Last DEX sale'} wide>
        {sold ? <><Digits>{sold.number}</Digits> <span className="text-base font-medium text-zinc-400">{sold.unit}</span></> : !isLoading && 'None yet'}
      </Stat>
    </dl>
  )
}

function Stat({ name, wide = false, children }: { name: string; wide?: boolean; children: React.ReactNode }) {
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
const TAB = { order: 'Orders', dispenser: 'Dispensers', buy: 'Dispensers', swap: 'Orders' } as const

const VERB = { Buy: 'text-green-400', Sell: 'text-red-400' } as const

/** Choosing one sets the form up beside it, and the chosen one stays lit. */
function OfferList({ asset, label, pick, page, className }: ViewerProps & { className: string }) {
  const trade = useHomeTrade()
  const opened = trade?.opened ?? null
  const { offers, loading } = useOffers(asset, label, pick, opened)
  // A trade that happened, or an order not in a block yet, is why this is open but nothing to take.
  const seen = opened?.price && opened.plan.kind !== 'order' && opened.plan.kind !== 'dispenser' && !(isPool(opened) && offers.some((o) => same(o.pick, opened))) ? opened : null
  // On the asset's own page the offer is somewhere in the lists below; the homepage's lists are about everything.
  const take = (p: Pick) => { if (!same(p, pick)) trade?.use(page ? { ...p, tab: TAB[p.plan.kind] } : p) }
  const line = seen?.price && <p className="pb-1 text-sm tabular-nums text-zinc-400">{seen.summary} <span className="whitespace-nowrap text-zinc-200"><Digits>{seen.price.number}</Digits> {seen.price.unit}</span></p>
  if (offers.length === 0) {
    return (
      <div className={`min-h-16 ${className}`}>
        {line}
        <p className="text-zinc-400">{loading ? 'Finding offers…' : seen?.waiting ? 'Nothing else is open yet. Check back once it is in a block.' : 'Nothing is open right now. Set your own price under Limit.'}</p>
      </div>
    )
  }
  return (
    <ul className={`grid gap-1.5 ${className}`}>
      {line && <li>{line}</li>}
      {offers.map((o) => (
        // On a phone the form is what a pick is for, so only the picked one stands above it.
        <li key={o.key} className={pick && !page && !o.chosen && offers.some((x) => x.chosen) ? 'hidden sm:block' : ''}>
          <button
            type="button"
            aria-pressed={o.chosen}
            onClick={() => take(o.pick)}
            className={`w-full rounded-2xl px-4 py-2 text-left tabular-nums ring-1 transition-colors ${o.chosen ? 'bg-zinc-800 ring-zinc-500' : 'bg-zinc-800/50 ring-transparent enabled:hover:bg-zinc-800'}`}
          >
            <span className="flex items-baseline justify-between gap-3">
              <span className={`font-semibold ${VERB[o.verb]}`}>{o.verb}</span>
              <span className="truncate text-sm text-zinc-400">{o.from}</span>
            </span>
            {o.price && <Price offer={o.price} />}
          </button>
          {o.better && (
            <button type="button" onClick={() => o.better && take(o.better.pick)} className={`block min-h-8 w-full rounded-lg px-4 text-left text-sm font-medium tabular-nums underline-offset-4 hover:underline ${same(o.better.pick, pick) ? 'text-zinc-400' : 'text-amber-300'}`}>
              {same(o.better.pick, pick) ? 'Using the better price,' : o.verb === 'Buy' ? 'Cheaper elsewhere,' : 'Someone pays more,'} {o.better.price.number} {o.better.price.unit}
            </button>
          )}
        </li>
      ))}
    </ul>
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

/** Moving along the list the pick came from. */
function Controls({ pick, label, page }: { pick: Pick | null; label: string; page?: boolean }) {
  const trade = useHomeTrade()
  return (
    <div className="-mr-2 flex h-11 shrink-0 items-center justify-end">
      {pick && (
        <>
          {trade?.place && (
            <>
              <Round label="Previous" onClick={trade.previous} path="M10 3L5 8l5 5" />
              <span className="hidden min-w-14 text-center sm:block text-sm tabular-nums text-zinc-400">{trade.place.at} of {trade.place.of}</span>
              <Round label="Next" onClick={trade.next} path="M6 3l5 5-5 5" />
            </>
          )}
          <Round label={page ? 'Clear' : `Put ${label} away`} onClick={trade?.clear} path="M3.5 3.5l9 9m0-9l-9 9" />
        </>
      )}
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

/** Where to go from here. */
function Onward({ asset, label, page }: { asset: string; label: string; page?: boolean }) {
  const link = 'inline-flex h-11 items-center font-medium text-zinc-300 underline-offset-4 transition-colors hover:text-zinc-50 hover:underline'
  return (
    <div className="flex gap-5">
      {page ? (
        <a href={`https://www.xcp.io/asset/${encodeURIComponent(asset)}`} target="_blank" rel="noopener noreferrer" className={link}>View on xcp.io</a>
      ) : (
        <>
          <Link href={`/${encodeURIComponent(label)}`} className={link}>Full page</Link>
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
    const [gives, gets] = plan.side === 'buy' ? [plan.quote, plan.asset] : [plan.asset, plan.quote]
    const ahead = entries.some((e) => e.kind === 'order' && e.give_asset === gives && e.get_asset === gets)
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
