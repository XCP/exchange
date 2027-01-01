'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Choices, Controls } from '@/components/browse/page-shell'
import { AssetArt } from '@/components/home/live-table'
import { Empty, MORE_BUTTON, useStretch, Waiting } from '@/components/list-parts'
import { useWorth, type Holding } from '@/components/portfolio/use-worth'
import { age } from '@/lib/age'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useNow } from '@/lib/hooks/useNow'
import { tradeHref } from '@/lib/trade-link'

const SHOW = [['all', 'All'], ['wanted', 'Wanted']] as const
const STEP = 25

const wantedNow = (h: Holding) => h.now > 0 || h.other != null
/** What one is worth where nobody is offering: never more than it can be had for, whatever one went for once. */
const each = (h: Holding) => Math.min(h.last?.usd ?? Infinity, h.floor ?? Infinity)

/** What a wallet holds: what it sells for now, what one last went for, and the least one is for sale at. */
export function PortfolioBalances({ address, mine }: { address: string; mine: boolean }) {
  const { holdings, xcpUsd, isLoading, error } = useWorth(address)
  const { quantity, money } = useDisplayPreferences()
  const now = useNow()
  const [show, setShow] = useState<'all' | 'wanted'>('all')
  const [named, setNamed] = useState('')
  // XCP, then what fetches most, then the dearest of the rest. A last price times a whole holding is never the order.
  const listed = useMemo(() => {
    const rank = (h: Holding) => (h.asset === 'XCP' ? 0 : wantedNow(h) ? 1 : Number.isFinite(each(h)) ? 2 : 3)
    return [...holdings].sort((a, b) => rank(a) - rank(b) || b.now - a.now || (rank(a) === 2 ? each(b) - each(a) : 0) || a.label.localeCompare(b.label))
  }, [holdings])
  const typed = named.trim().toUpperCase()
  const [rows, more] = useStretch(listed.filter((h) => (show === 'all' || h.asset === 'XCP' || wantedNow(h)) && h.label.toUpperCase().includes(typed)), STEP)
  if (isLoading) return <Waiting rows={STEP} />
  if (!holdings.length) return error ? <Empty>Could not load balances</Empty> : <Empty action={mine && <Link href="/XCP" className={MORE_BUTTON}>Buy XCP</Link>}>No tokens</Empty>
  const none = <span className="text-zinc-600">–</span>
  const fetches = (h: Holding) => (h.now > 0 ? (xcpUsd == null ? `${quantity(h.now)} XCP` : money(h.now * xcpUsd)) : h.other ? `${quantity(h.other.price * Math.min(h.other.amount, h.held))} ${h.other.quote_asset}` : null)
  return (
    <>
      <Controls><Choices label="Show" options={SHOW} value={show} onChange={setShow} />
        {holdings.length > STEP && <input value={named} onChange={(e) => setNamed(e.target.value)} placeholder={`Find in ${holdings.length.toLocaleString('en-US')}`} aria-label="Find a token" className="h-11 w-36 min-w-0 rounded-full bg-zinc-950/60 px-4 text-zinc-100 outline-none ring-inset ring-zinc-600 placeholder:text-zinc-500 focus:ring-1 sm:w-52" />}
      </Controls>
      <div className="mt-2 hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 lg:flex">
        <span className="flex-1">Asset</span><span className="w-32 text-right">{mine ? 'You have' : 'Holds'}</span><span className="w-40 text-right">Last sale</span><span className="w-32 text-right">Floor price</span><span className="w-32 text-right">Sells now for</span>{mine && <span className="w-20" />}
      </div>
      {!rows.length && <Empty>Nothing by that name</Empty>}
      <ul className="tabular-nums">
        {rows.map((h) => {
          const ago = h.last && now ? age(h.last.time, now) : null
          return (
            <li key={h.asset} className="relative flex h-15 items-center gap-3 rounded-xl px-2 transition-colors hover:bg-zinc-800/60 lg:gap-4">
              <AssetArt asset={h.asset} className="size-9 rounded-lg" size={36} />
              <Link href={`/${encodeURIComponent(h.label)}`} prefetch={false} className="min-w-0 flex-1">
                <span aria-hidden className="absolute inset-0" /><span className="block truncate font-medium text-zinc-100">{h.label}</span>
                {(h.floor != null || h.last) && <span className="block truncate text-sm text-zinc-400 lg:hidden">{h.floor != null ? `Floor ${money(h.floor, true)}` : `Sold ${money(h.last!.usd, true)}, ${ago}`}</span>}
              </Link>
              <span className="hidden w-32 text-right text-zinc-100 lg:block">{quantity(h.held)}</span>
              <span className="hidden w-40 text-right lg:block">{h.last ? <><span className="text-zinc-100">{money(h.last.usd, true)}</span><span className="ml-2 inline-block w-9 text-zinc-500">{ago}</span></> : none}</span>
              <span className="hidden w-32 text-right text-zinc-100 lg:block">{h.floor != null ? money(h.floor, true) : none}</span>
              <span className="text-right lg:w-32"><span className="block text-zinc-100">{fetches(h) ?? none}</span><span className="block text-sm text-zinc-500 lg:hidden">{quantity(h.held)}</span></span>
              {mine && <Link prefetch={false} href={h.best ? tradeHref(h.asset, { side: 'sell', way: 'limit', against: 'XCP', price: String(h.best.price) }) : h.other ? tradeHref(h.asset, { side: 'sell', way: 'limit', against: h.other.quote_asset, price: String(h.other.price) }) : tradeHref(h.asset, { side: 'sell' })} aria-label={`Sell ${h.asset}`} className="relative flex h-10 w-16 shrink-0 items-center justify-center rounded-full bg-zinc-800 font-medium text-zinc-100 transition-colors hover:bg-zinc-700 sm:w-20">Sell</Link>}
            </li>
          )
        })}
      </ul>
      {more}
    </>
  )
}
