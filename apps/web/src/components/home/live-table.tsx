'use client'

import { useMemo, useState } from 'react'
import BigNumber from 'bignumber.js'
import Image from 'next/image'
import Link from 'next/link'
import { plainClick, useHomeTrade, type Pick } from '@/components/home/trade-state'
import { useTradingMempool, type MempoolEntry } from '@/lib/hooks/useMempool'
import { useMatches } from '@/lib/hooks/useMatches'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { useDispensersLatest, useDispensesLatest } from '@/lib/hooks/useDispensersLatest'
import { useBtcPrice, useLatestBlock, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useNow } from '@/lib/hooks/useNow'
import { MISSING, splitZeros } from '@/lib/read-number'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { dispensePayments, openDispensers, openOrders } from '@/lib/open-offers'
import { mempoolRows, type FeedRow } from '@/lib/live-feed'
import { repeatTrade } from '@/lib/trade-plan'
import { XCP_IMG_BASE } from '@/utils/constants'

const TAPE_ROWS = 14

/** The same soft panel the swap form sits in. */
export const PANEL = 'rounded-3xl bg-zinc-900/60 p-3 sm:p-5'

const TABS = ['Orders', 'Matches', 'Dispensers', 'Mempool'] as const
type Tab = (typeof TABS)[number]

/** Where each feed carries on, in every currency. */
const MORE: Record<Tab, { label: string; href: string }> = {
  Orders: { label: 'All orders, every currency', href: '/explore/orders' },
  Matches: { label: 'All markets, every currency', href: '/explore/markets' },
  Dispensers: { label: 'All dispensers', href: '/explore/dispensers' },
  Mempool: { label: 'More activity, every currency', href: '/mempool' },
}

/**
 * The market in three lists, and off to the side the mempool, for watching
 * rather than acting. Each list starts with its own pending transactions, so a
 * new order shows up here before it is on the chain.
 */
export function LiveActivity() {
  const { count } = useTradingMempool()
  const [tab, setTab] = useState<Tab>('Orders')
  return (
    <section id="activity" aria-label="Live activity" className={`min-w-0 scroll-mt-24 ${PANEL}`}>
      <TabRow
        label="Activity"
        value={tab}
        onChange={(t) => setTab(t as Tab)}
        tabs={TABS.map((t) => (t === 'Mempool' ? { id: t, label: t, count, end: true } : { id: t, label: t }))}
      />
      <div className="mt-2">
        {tab === 'Orders' && <Orders />}
        {tab === 'Matches' && <Matches />}
        {tab === 'Dispensers' && <Dispensers />}
        {tab === 'Mempool' && <Mempool />}
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 px-2">
        <Link href={MORE[tab].href} className="inline-flex h-11 items-center font-medium text-zinc-400 transition-colors hover:text-zinc-100">{MORE[tab].label}</Link>
        <BlockClock />
      </div>
    </section>
  )
}

/** A feed's settled rows under whatever of its kind is still waiting. */
function useWithPending(kind: MempoolEntry['kind'], settled: FeedRow[], limit = TAPE_ROWS): FeedRow[] {
  const { entries } = useTradingMempool()
  return useMemo(() => {
    const pending = mempoolRows(entries.filter((e) => e.kind === kind))
    const waiting = new Set(pending.map((r) => r.txHash))
    return [...pending, ...settled.filter((r) => !waiting.has(r.txHash))].filter(inMainCurrency).slice(0, limit)
  }, [entries, settled, kind, limit])
}

/**
 * The homepage is the XCP and BTC market. Pairs priced in anything else are a
 * few trades in a hundred, and their prices mean nothing to most readers;
 * Explore has them.
 */
const inMainCurrency = (row: FeedRow) => row.paid == null || row.paid.asset === 'XCP' || row.paid.asset === 'BTC'

function useOrderRows() {
  const { orders, isLoading } = useLatestOrders('open', { includeTotal: false })
  const height = useLatestBlock()?.height ?? null
  return { rows: useMemo(() => openOrders(orders, height), [orders, height]), isLoading }
}

/** What you could fill right now. */
function Orders() {
  const { rows, isLoading } = useOrderRows()
  return <Feed rows={useWithPending('order', rows)} loading={isLoading} empty="No open orders right now." amount="Left" />
}

function useMatchRows() {
  const { matches, isLoading } = useMatches()
  const rows = useMemo(() => matches.map((m): FeedRow => ({
    key: m.key, txHash: m.txHash, pending: false, offer: false, state: 'Filled', source: m.taker, timestamp: m.time,
    verb: m.side === 'buy' ? 'Buy' : 'Sell', tone: m.side,
    asset: m.base, label: m.baseLabel, amount: m.amount, paid: { amount: m.total, asset: m.quote },
    trade: repeatTrade({ side: m.side, asset: m.base, label: m.baseLabel, quote: m.quoteAsset, quoteLabel: m.quote }),
  })), [matches])
  return { rows, isLoading }
}

function Matches() {
  const { rows, isLoading } = useMatchRows()
  return <Feed rows={useWithPending('match', rows)} loading={isLoading} empty="No matches to show right now." />
}

function useDispenserRows() {
  const { dispensers, isLoading } = useDispensersLatest({ status: 'open', includeTotal: false }, 40)
  return { rows: useMemo(() => openDispensers(dispensers), [dispensers]), isLoading }
}

function useDispenseRows() {
  const { dispenses, isLoading } = useDispensesLatest({ includeTotal: false }, 60)
  return { rows: useMemo(() => dispensePayments(dispenses), [dispenses]), isLoading }
}

/** One row fewer than the other feeds, to leave room for the second heading. */
const OPEN_ROWS = 6
const SOLD_ROWS = 7

/**
 * Dispensers and what they have sold, as two short lists. Mixed together, new
 * dispensers would be lost among the sales, which outnumber them several times over.
 */
function Dispensers() {
  const open = useDispenserRows()
  const sold = useDispenseRows()
  const openRows = useWithPending('dispenser', open.rows, OPEN_ROWS)
  const soldRows = useWithPending('dispense', sold.rows, SOLD_ROWS)
  if ((open.isLoading && !openRows.length) || (sold.isLoading && !soldRows.length)) return <Skeleton />
  return (
    <div className="space-y-5">
      <div><Feed title="Open now" rows={openRows} loading={false} empty="No open dispensers right now." amount="Left" worth="each" /></div>
      <div><Feed title="Just sold" rows={soldRows} loading={false} empty="No sales to show right now." worth="each" /></div>
    </div>
  )
}

/** Room for thirteen rows under two headings, however they are shared out. */
const SPLIT_ROWS = 13

/**
 * What is waiting for a block, and what just made it into one. The second list
 * keeps the tab useful when nothing is waiting, which is often.
 */
function Mempool() {
  const { entries, isLoading, upstreamOk } = useTradingMempool()
  const { rows: settled, loading } = useSettled()
  const waiting = useMemo(() => mempoolRows(entries).filter(inMainCurrency).slice(0, SPLIT_ROWS - 3), [entries])
  const held = new Set(entries.map((e) => e.tx_hash))
  const confirmed = settled.filter((r) => inMainCurrency(r) && !held.has(r.txHash)).slice(0, SPLIT_ROWS - Math.max(1, waiting.length))
  if (isLoading || (loading && !confirmed.length)) return <Skeleton />
  return (
    <div className="space-y-5">
      <div>
        <Feed
          title="Waiting for a block"
          rows={waiting}
          loading={false}
          empty={upstreamOk ? 'No trades waiting right now. New ones show up here within seconds.' : 'Could not reach the Counterparty node just now.'}
        />
      </div>
      <div><Feed title="Just confirmed" rows={confirmed} loading={false} empty="No activity to show right now." /></div>
    </div>
  )
}

interface TabSpec { id: string; label: string; icon?: string; count?: number; /** Set apart, at the far end of the row. */ end?: boolean }

function TabRow({ label, tabs, value, onChange }: { label: string; tabs: TabSpec[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-3 flex min-w-0 max-w-[calc(100%+1.5rem)] items-center gap-3 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:max-w-full sm:gap-6 sm:px-0">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={(e) => {
            onChange(t.id)
            e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' })
          }}
          className={`flex h-11 shrink-0 items-center gap-2 font-semibold tracking-tight transition-colors sm:text-xl ${t.end ? 'ml-auto' : ''} ${
            value === t.id ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          {t.icon && <AssetArt asset={t.icon} className="size-5 rounded-full" size={20} />}
          {t.label}
          {t.count ? (
            <span className="flex items-center gap-1.5 text-sm font-medium tabular-nums text-amber-400">
              <LiveDot />
              {t.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  )
}

/** Pending transactions, running straight on into the trades that just settled. */
export function MempoolStream({ limit }: { limit: number }) {
  const { entries, isLoading, upstreamOk } = useTradingMempool()
  const { rows: settled, loading } = useSettled()
  const pending = useMemo(() => mempoolRows(entries), [entries])
  // A trade can be in both feeds for a moment as its block lands.
  const waiting = new Set(pending.map((r) => r.txHash))
  const rows = [...pending, ...settled.filter((r) => !waiting.has(r.txHash))].slice(0, limit)
  return (
    <>
      {!upstreamOk && <p className="px-2 py-3 text-amber-300">Could not reach the Counterparty node just now, so this list may be incomplete.</p>}
      <Feed rows={rows} loading={isLoading || loading} empty="No activity to show right now." />
    </>
  )
}

/** The pulse that says a number is live. */
export function LiveDot() {
  return (
    <span aria-hidden className="relative flex size-2">
      <span className="absolute inline-flex size-full rounded-full bg-amber-400 opacity-60 motion-safe:animate-ping" />
      <span className="relative inline-flex size-2 rounded-full bg-amber-400" />
    </span>
  )
}

/** The chain's own heartbeat, under the lists it drives. */
export function BlockClock() {
  const block = useLatestBlock()
  const now = useNow()
  if (!block) return null
  return (
    <a
      href={`https://www.xcp.io/block/${block.height}`}
      target="_blank"
      rel="noopener noreferrer"
      className="text-sm tabular-nums text-zinc-500 transition-colors hover:text-zinc-300"
    >
      Block {block.height.toLocaleString('en-US')}
      {now > 0 && <span className="hidden sm:inline">, {age(block.timestamp, now)} ago</span>}
    </a>
  )
}

export function AssetArt({ asset, className, size }: { asset: string; className: string; size: number }) {
  const [broken, setBroken] = useState(false)
  if (asset === 'BTC') {
    return (
      <span aria-hidden className={`flex shrink-0 items-center justify-center bg-[#f7931a] font-bold text-white ${className}`} style={{ fontSize: size * 0.6 }}>
        ₿
      </span>
    )
  }
  if (broken || !asset) {
    return (
      <span aria-hidden className={`flex shrink-0 items-center justify-center bg-zinc-800 text-[10px] font-semibold text-zinc-400 ${className}`}>
        {asset.slice(0, 2)}
      </span>
    )
  }
  return (
    <Image
      src={`${XCP_IMG_BASE}/icon/${asset}`}
      alt=""
      width={size}
      height={size}
      unoptimized
      onError={() => setBroken(true)}
      className={`shrink-0 bg-zinc-900 object-cover ${className}`}
    />
  )
}

function age(ts: number | null, now: number): string {
  if (!ts || !now) return ''
  const s = Math.max(0, Math.floor(now - ts))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

const HEAD = 'hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 sm:flex'

/**
 * The tape. Read left to right it answers, in order: buy or sell, what, at
 * what price, how much, for how much in total, and when. New lines slide in.
 */
function Feed({ title, rows, loading, empty, amount = 'Amount', worth = 'total' }: {
  /** Names the list where a tab holds more than one. */
  title?: string
  rows: FeedRow[]
  loading: boolean
  empty: string
  amount?: string
  /** What the money column is worth of: the whole trade, or one unit when nothing has been bought yet. */
  worth?: 'total' | 'each'
}) {
  const now = useNow()
  const trade = useHomeTrade()
  const { quantity, price: readPrice, money } = useDisplayPreferences()
  const { xcpUsd } = useXcpPrice()
  const btcUsd = useBtcPrice()
  const usdPer: Record<string, number | null | undefined> = { XCP: xcpUsd, BTC: btcUsd }
  const heading = title && <h3 className="text-base font-semibold text-zinc-200">{title}</h3>
  /** A row as the hero shows it. */
  const toPick = (r: FeedRow): Pick | null => {
    if (!r.trade) return null
    const each = r.paid && r.amount ? r.paid.amount / r.amount : null
    const rate = r.paid ? usdPer[r.paid.asset] : null
    return {
      key: r.key,
      plan: r.trade,
      summary: describe(r, r.amount == null ? '' : quantity(r.amount)),
      price: r.paid && each != null ? { ...readPrice(each, r.paid.asset), money: rate == null ? '' : money(each * rate, true) } : undefined,
    }
  }
  if (rows.length === 0) return loading ? <Skeleton /> : <>{heading && <div className="px-2">{heading}</div>}<Empty>{empty}</Empty></>

  return (
    <>
      {heading && <div className="flex h-10 items-center px-2 sm:hidden">{heading}</div>}
      <div className={HEAD}>
        {heading ? <div className="flex-1">{heading}</div> : <><span className="w-16">Type</span><span className="flex-1">Asset</span></>}
        <span className="w-44 text-right">Price</span>
        <span className="hidden w-26 shrink-0 text-right md:block">{amount}</span>
        <span className="w-24 text-right">{worth === 'each' ? 'Each' : 'Value'}</span>
        <span className="w-28 text-right">Status</span>
      </div>
      <ul>
        {rows.map((r) => {
          const each = r.paid && r.amount ? r.paid.amount / r.amount : null
          const shown = r.paid && each != null ? readPrice(each, r.paid.asset) : null
          const rate = r.paid ? usdPer[r.paid.asset] : null
          const counted = worth === 'each' ? each : r.paid?.amount
          const value = rate != null && counted != null ? money(counted * rate, worth === 'each') : r.paid ? MISSING : null
          const exact = r.paid ? `${new BigNumber(counted ?? 0).decimalPlaces(8).toFormat()} ${r.paid.asset}` : undefined
          const price = shown && <><Digits>{shown.number}</Digits> <Unit>{shown.unit}</Unit></>
          return (
            <li key={r.key} className={`feed-row relative flex h-15 items-center gap-3 rounded-xl px-2 tabular-nums transition-colors hover:bg-zinc-800/60 sm:gap-4 ${trade?.pick?.key === r.key ? 'bg-zinc-800/60' : ''}`}>
              <span className={`hidden w-16 shrink-0 font-semibold sm:block ${TONE[r.tone]}`}>{r.verb}</span>
              <AssetArt asset={r.asset} className="size-9 rounded-lg" size={36} />
              <div className="min-w-0 flex-1">
                <Link
                  href={r.href ?? `/${encodeURIComponent(r.label)}`}
                  onClick={(e) => {
                    const pick = toPick(r)
                    if (!trade || !pick || !plainClick(e)) return
                    e.preventDefault()
                    trade.choose(pick, rows.map(toPick).filter((p) => p !== null))
                  }}
                  className="block truncate font-medium text-zinc-100">
                  <span aria-hidden className="absolute inset-0" />
                  {r.label}
                </Link>
                <span className="block truncate text-sm text-zinc-400 sm:hidden">
                  <span className={`font-medium ${TONE[r.tone]}`}>{r.verb}</span>{price && <> {price}</>}
                </span>
              </div>
              <span className="hidden w-44 shrink-0 whitespace-nowrap text-right text-zinc-100 sm:block" title={each == null || !r.paid ? undefined : `${new BigNumber(each).decimalPlaces(12).toFormat()} ${r.paid.asset}`}>{price}</span>
              <span className="hidden w-26 shrink-0 text-right text-zinc-300 md:block" title={r.amount == null ? undefined : new BigNumber(r.amount).toFormat()}>{r.amount == null ? '' : quantity(r.amount)}</span>
              <span className="hidden w-24 shrink-0 text-right text-zinc-100 sm:block" title={exact}>{value}</span>
              <a
                href={`https://www.xcp.io/tx/${r.txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`relative flex h-11 shrink-0 flex-col items-end justify-center text-sm sm:w-28 ${r.pending ? 'text-amber-400' : 'text-zinc-500'}`}
              >
                <span className="text-base text-zinc-100 sm:hidden">{value ?? (r.amount == null ? '' : quantity(r.amount))}</span>
                <span className="flex items-center gap-1.5"><Status row={r} now={now} /></span>
              </a>
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** What the row is, in words, to go beside its price. */
function describe(r: FeedRow, amount: string): string {
  if (r.trade?.kind === 'order') return r.tone === 'buy' ? `Someone wants to buy ${amount}` : `Someone is selling ${amount}`
  if (r.trade?.kind === 'dispenser') return `${amount} left in this dispenser`
  if (r.amount == null) return 'Bought together with other assets'
  return r.pending ? `Being ${r.tone === 'buy' ? 'bought' : 'sold'} right now` : `Last ${r.tone === 'buy' ? 'bought' : 'sold'} for`
}

const TONE = { buy: 'text-green-400', sell: 'text-red-400', plain: 'text-zinc-400' } as const

/** Where a row stands, and since when. An offer you could still take is the one that stands out. */
function Status({ row, now }: { row: FeedRow; now: number }) {
  const word = row.pending ? 'Pending' : row.state
  return (
    <>
      {row.pending && <LiveDot />}
      {word && <span className={row.pending ? '' : row.offer ? 'text-zinc-100' : 'text-zinc-500'}>{word}</span>}
      <span className={row.pending ? '' : 'text-zinc-500'}>{age(row.timestamp, now)}</span>
    </>
  )
}

/** A price with its placeholder zeros stepped back, so the eye lands on the digits that differ. */
export function Digits({ children }: { children: string }) {
  const [before, digits, after] = splitZeros(children)
  return <>{before && <span className="text-zinc-500">{before}</span>}{digits}{after && <span className="text-zinc-500">{after}</span>}</>
}

/** A currency's name beside its number, quiet enough that the numbers line up as a column. */
function Unit({ children }: { children: string }) {
  return <span className="text-zinc-500">{children.length > 8 ? `${children.slice(0, 7)}…` : children}</span>
}

/** Everything on the chain, newest first: trades that happened and offers still open. */
function useSettled() {
  const matches = useMatchRows()
  const dispenses = useDispenseRows()
  const orders = useOrderRows()
  const dispensers = useDispenserRows()
  const rows = useMemo(
    () => [...matches.rows, ...dispenses.rows, ...orders.rows, ...dispensers.rows].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)),
    [matches.rows, dispenses.rows, orders.rows, dispensers.rows],
  )
  return { rows, loading: matches.isLoading || dispenses.isLoading || orders.isLoading || dispensers.isLoading }
}

/** A move with its direction drawn as well as coloured, so it reads without the colour. */
export function Change({ value, quiet = false }: { value: number | null; /** Falls in grey, where red would shout. */ quiet?: boolean }) {
  if (value == null) return <span className="text-zinc-600">–</span>
  const flat = Math.abs(value) < 0.05
  return (
    <span className={`inline-flex items-center gap-1 font-medium ${flat ? 'text-zinc-400' : value > 0 ? 'text-green-400' : quiet ? 'text-zinc-400' : 'text-red-400'}`}>
      {!flat && (
        <svg aria-hidden viewBox="0 0 10 8" className={`h-2 w-2.5 fill-current ${value < 0 ? 'rotate-180' : ''}`}><path d="M5 0l5 8H0z" /></svg>
      )}
      <span className="sr-only">{flat ? 'unchanged' : value > 0 ? 'up' : 'down'}</span>
      {Math.abs(value).toFixed(Math.abs(value) >= 100 ? 0 : 1)}%
    </span>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-2 py-14 text-zinc-500">{children}</p>
}

function Skeleton() {
  return (
    <ul aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex h-16 items-center gap-4 px-2">
          <span className="size-10 rounded-lg bg-zinc-800" />
          <span className="h-4 w-40 rounded bg-zinc-800" />
          <span className="ml-auto h-4 w-24 rounded bg-zinc-800" />
        </li>
      ))}
    </ul>
  )
}
