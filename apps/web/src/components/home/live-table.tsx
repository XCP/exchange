'use client'

import { createContext, Fragment, useContext, useMemo, useState } from 'react'
import BigNumber from 'bignumber.js'
import Image from 'next/image'
import Link from 'next/link'
import { DividerPool, LookSwitch, MergedPool, type PoolLook } from '@/components/home/pool-line'
import { PoolFacts, usePoolRows } from '@/components/home/pool-tab'
import { plainClick, useHomeTrade } from '@/components/home/trade-state'
import { useToPick, useUsdPer } from '@/components/home/use-pick'
import { useTradingMempool, type MempoolEntry } from '@/lib/hooks/useMempool'
import { useMatches } from '@/lib/hooks/useMatches'
import { useAssetPoolVenue, type PoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import type { AssetTrade } from '@/lib/hooks/useAssetTrades'
import { useHistory } from '@/lib/hooks/useHistory'
import { useLatestOrders, type LatestOrder } from '@/lib/hooks/useLatestOrders'
import { useDispensersLatest, useDispensesLatest, type LatestDispense } from '@/lib/hooks/useDispensersLatest'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { useExpected } from '@/lib/hooks/useExpected'
import { useNow } from '@/lib/hooks/useNow'
import { MISSING, splitZeros } from '@/lib/read-number'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { dispensePayments, openDispensers, openOrders, pastOrders } from '@/lib/open-offers'
import { age } from '@/lib/age'
import { mempoolRows, type FeedRow } from '@/lib/live-feed'
import type { Expected } from '@/lib/expected-match'
import { isPool, poolLadder, poolOffers } from '@/lib/pool-offers'
import { orderBook } from '@/lib/order-book'
import { repeatTrade } from '@/lib/trade-plan'
import { XCP_IMG_BASE } from '@/utils/constants'
import { formatAddress } from '@/utils/format-address'

const TAPE_ROWS = 20
const MORE_ROWS = 20
/** On an asset's page, where open orders share the tab with past ones. */
const OPEN_ORDERS = 12
const PAST_ROWS = 10

/** The same soft panel the swap form sits in. */
export const PANEL = 'rounded-3xl bg-zinc-900/60 p-3 sm:p-5'

const TABS = ['Orders', 'Matches', 'Dispensers', 'Pool', 'Mempool'] as const
type Tab = (typeof TABS)[number]

const FOOT = 'inline-flex h-11 items-center font-medium text-zinc-400 transition-colors hover:text-zinc-100'

/** Where each feed carries on, in every currency. */
const MORE: Record<Tab, { label: string; href: string }> = {
  Orders: { label: 'All orders', href: '/explore/orders' },
  Matches: { label: 'All markets', href: '/explore/markets' },
  Dispensers: { label: 'All dispensers', href: '/explore/dispensers' },
  Pool: { label: 'All pools', href: '/explore/pools' },
  Mempool: { label: 'All activity', href: '/mempool' },
}

/** Rows asked for on the homepage beyond the first screenful. */
const Extra = createContext(0)
/** Where the homepage stops and the full pages take over. */
const MOST_ROWS = 100

/** The one asset the lists are about, or null for the whole market. */
const Only = createContext<string | null>(null)

/**
 * The market in three lists, and off to the side the mempool, for watching
 * rather than acting. Each list starts with its own pending transactions, so a
 * new order shows up here before it is on the chain.
 */
export function LiveActivity({ asset }: { asset?: string }) {
  const { entries } = useTradingMempool()
  const count = asset ? mempoolRows(entries).filter((r) => r.asset === asset).length : entries.length
  const [tab, setTab] = useState<Tab>('Orders')
  const [extra, setExtra] = useState(0)
  const open = (t: Tab) => { setTab(t); setExtra(0) }
  const venue = usePoolOf(asset ?? null)
  const trade = useHomeTrade()
  const version = trade?.version ?? 0
  const [followed, setFollowed] = useState(version)
  // Follow each pick once, so the tabs stay free to be changed afterwards.
  if (version !== followed) {
    setFollowed(version)
    if (trade?.pick?.tab) setTab(trade.pick.tab)
  }
  return (
    <section id="activity" aria-label="Live activity" className={`min-w-0 scroll-mt-24 ${PANEL}`}>
      <TabRow
        label="Activity"
        value={tab}
        onChange={(t) => open(t as Tab)}
        tabs={TABS.filter((t) => t !== 'Pool' || venue).map((t) => (t === 'Mempool' ? { id: t, label: t, count, end: true } : { id: t, label: t }))}
      />
      <div className="mt-2">
        <Extra value={extra}><Only value={asset ?? null}>
          {tab === 'Orders' && <Orders />}
          {tab === 'Matches' && <Matches />}
          {tab === 'Dispensers' && <Dispensers />}
          {tab === 'Pool' && asset && venue && <Pool asset={asset} venue={venue} />}
          {tab === 'Mempool' && <Mempool />}
        </Only></Extra>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4 px-2">
        {asset ? <span className="h-11" /> : (
          <span className="flex gap-5">
            {tab !== 'Mempool' && TAPE_ROWS + extra < MOST_ROWS && <button type="button" onClick={() => setExtra(extra + MORE_ROWS)} className={FOOT}>Show more</button>}
            <Link href={MORE[tab].href} className={FOOT}>{MORE[tab].label}</Link>
          </span>
        )}
        <BlockClock />
      </div>
    </section>
  )
}

/** A feed's settled rows under whatever of its kind is still waiting. */
function useWithPending(kind: MempoolEntry['kind'], settled: FeedRow[], limit = TAPE_ROWS): FeedRow[] {
  const { entries } = useTradingMempool()
  const wanted = useWanted()
  return useMemo(() => {
    const pending = mempoolRows(entries.filter((e) => e.kind === kind))
    const waiting = new Set(pending.map((r) => r.txHash))
    return [...pending, ...settled.filter((r) => !waiting.has(r.txHash))].filter(wanted).slice(0, limit)
  }, [entries, settled, kind, limit, wanted])
}

/**
 * The homepage is the XCP and BTC market. Pairs priced in anything else are a
 * few trades in a hundred, and their prices mean nothing to most readers;
 * Explore has them.
 */
const inMainCurrency = (row: FeedRow) => row.paid == null || row.paid.asset === 'XCP' || row.paid.asset === 'BTC'

/** On an asset's page, everything about it, whatever it is priced in. */
function useWanted(): (row: FeedRow) => boolean {
  const only = useContext(Only)
  return useMemo(() => (only ? (r: FeedRow) => r.asset === only : inMainCurrency), [only])
}

function useOrderRows() {
  const only = useContext(Only) ?? undefined
  const { orders, isLoading } = useLatestOrders('open', { baseAsset: only, includeTotal: false })
  const height = useLatestBlock()?.height ?? null
  return { rows: useMemo(() => openOrders(orders, height), [orders, height]), isLoading }
}

/** The pool an asset trades through; XCP is the other side of nearly all of them and has none of its own. */
function usePoolOf(asset: string | null): PoolVenue | null {
  return useAssetPoolVenue(asset === 'XCP' ? null : asset).preferred
}

/**
 * What you could fill right now. Where the asset has an XCP pool, that is the
 * price everyone here is up against, so orders go by price with the pool in its place.
 */
function Orders() {
  const only = useContext(Only)
  const { rows, isLoading } = useOrderRows()
  const all = useWithPending('order', rows, TAPE_ROWS + useContext(Extra))
  return only ? <AssetOrders asset={only} /> : <Feed rows={all} loading={isLoading} empty="No open orders right now." amount="Left" />
}

/** DRAFT: keeps the look being tried while moving between assets. */
let lastLook: PoolLook = 'Merged'

/** One asset's orders: what is open, then how the latest ones before that ended. */
function AssetOrders({ asset: only }: { asset: string }) {
  const { rows, isLoading } = useOrderRows()
  const past = useHistory<LatestOrder>(`/orders/latest?base_asset=${encodeURIComponent(only)}&count=0`, 'orders')
  const ended = useMemo(() => pastOrders(past.items).filter((r) => r.asset === only), [past.items, only])
  const venue = usePoolOf(only)
  const all = useWithPending('order', rows, 200)
  const [look, setLook] = useState<PoolLook>(lastLook)
  const divisible = useAssetInfo(only).info?.divisible
  if (isLoading && !all.length) return <Skeleton />
  const history = <Growing title="Past orders" status="Status, placed" first={PAST_ROWS} rows={ended} past={past} empty="No past orders." />
  if (venue?.counter_asset === 'XCP' && venue.asset_reserve > 0) {
    const offers = poolOffers(only, only, venue, divisible ?? true)
    const ladder = look === 'Ladder' ? poolLadder(only, only, venue, divisible ?? true) : []
    const { above, below, others } = orderBook([...all, ...ladder], venue.counter_reserve / venue.asset_reserve, OPEN_ORDERS + ladder.length)
    const line = look === 'Merged' ? <MergedPool offers={offers} venue={venue} asset={only} /> : look === 'Divider' ? <DividerPool offers={offers} /> : null
    return (
      <div className="space-y-5">
        <LookSwitch look={look} onChange={(l) => { lastLook = l; setLook(l) }} />
        <div><Feed title="Open now" rows={[...above, ...below]} loading={false} empty="" amount="Left" line={line ? { at: above.length, row: line } : undefined} /></div>
        {others.length > 0 && <div><Feed title="Open, priced in something else" rows={others} loading={false} empty="" amount="Left" /></div>}
        {history}
      </div>
    )
  }
  return (
    <div className="space-y-5">
      <Growing title="Open now" first={OPEN_ORDERS} rows={all} empty="No open orders right now." amount="Left" />
      {history}
    </div>
  )
}

/** What the asset's pool holds, and everything that has gone through it. */
function Pool({ asset, venue }: { asset: string; venue: PoolVenue }) {
  const { rows, isLoading } = usePoolRows(asset, venue)
  return (
    <>
      <PoolFacts asset={asset} venue={venue} />
      <div className="mt-2"><Growing first={TAPE_ROWS - 2} rows={rows} past={{ isLoading, older: false, fetching: false, load: () => {} }} empty="Nothing has gone through this pool yet." /></div>
    </>
  )
}

function useMatchRows() {
  const { matches, isLoading } = useMatches(useContext(Extra) ? MOST_ROWS : 40)
  const rows = useMemo(() => matches.map((m): FeedRow => ({
    key: m.key, txHash: m.txHash, pending: false, offer: false, state: 'Filled', source: m.taker, timestamp: m.time,
    verb: m.side === 'buy' ? 'Buy' : 'Sell', tone: m.side,
    asset: m.base, label: m.baseLabel, amount: m.amount, paid: { amount: m.total, asset: m.quote },
    trade: repeatTrade({ side: m.side, asset: m.base, label: m.baseLabel, quote: m.quoteAsset, quoteLabel: m.quote }),
  })), [matches])
  return { rows, isLoading }
}

function Matches() {
  const only = useContext(Only)
  const { rows, isLoading } = useMatchRows()
  const all = useWithPending('match', rows, TAPE_ROWS + useContext(Extra))
  return only ? <AssetMatches asset={only} /> : <Feed rows={all} loading={isLoading} empty="No matches to show right now." />
}

function AssetMatches({ asset }: { asset: string }) {
  const past = useHistory<AssetTrade>(`/asset/${encodeURIComponent(asset)}/trades?venue=dex`, 'trades')
  const rows = useMemo(() => past.items.map((t): FeedRow => ({
    key: `trade:${t.kind}:${t.id}`, txHash: t.tx_hash, pending: false, offer: false, state: 'Filled', source: t.counterparty, timestamp: t.block_time,
    verb: t.side === 'buy' ? 'Buy' : 'Sell', tone: t.side,
    asset, label: asset, amount: t.amount, paid: { amount: t.price * t.amount, asset: t.quote_asset },
    trade: repeatTrade({ side: t.side, asset, quote: t.quote_asset }),
  })), [past.items, asset])
  return <Growing first={TAPE_ROWS} rows={useWithPending('match', rows, Infinity)} past={past} empty="No matches yet." />
}

function useDispenserRows() {
  const extra = useContext(Extra)
  const asset = useContext(Only) ?? undefined
  const { dispensers, isLoading } = useDispensersLatest({ asset, status: 'open', includeTotal: false }, extra || asset ? 200 : 40)
  // Across the market the newest are the news; within one asset it is the cheapest that matter.
  return { rows: useMemo(() => openDispensers(asset ? [...dispensers].sort((a, b) => a.price - b.price) : dispensers), [dispensers, asset]), isLoading }
}

function useDispenseRows() {
  const asset = useContext(Only) ?? undefined
  const extra = useContext(Extra)
  const { dispenses, isLoading } = useDispensesLatest({ asset, includeTotal: false }, extra ? 200 : 60)
  return { rows: useMemo(() => dispensePayments(dispenses), [dispenses]), isLoading }
}

/** One row fewer than the other feeds, to leave room for the second heading. */
const OPEN_ROWS = 9
const SOLD_ROWS = 10

/**
 * Dispensers and what they have sold, as two short lists. Mixed together, new
 * dispensers would be lost among the sales, which outnumber them several times over.
 */
function Dispensers() {
  const only = useContext(Only)
  const open = useDispenserRows()
  const sold = useDispenseRows()
  const half = useContext(Extra) / 2
  const openRows = useWithPending('dispenser', open.rows, only ? Infinity : OPEN_ROWS + half)
  const soldRows = useWithPending('dispense', sold.rows, SOLD_ROWS + half)
  if ((open.isLoading && !openRows.length) || (sold.isLoading && !soldRows.length)) return <Skeleton />
  if (only) {
    return (
      <div className="space-y-5">
        <Growing title="Open now" first={OPEN_ROWS} rows={openRows} empty="No open dispensers right now." amount="Left" worth="each" />
        <PastSales asset={only} />
      </div>
    )
  }
  return (
    <div className="space-y-5">
      <div><Feed title="Open now" rows={openRows} loading={false} empty="No open dispensers right now." amount="Left" worth="each" /></div>
      <div><Feed title="Just sold" rows={soldRows} loading={false} empty="No sales to show right now." worth="each" /></div>
    </div>
  )
}

function PastSales({ asset }: { asset: string }) {
  const past = useHistory<LatestDispense>(`/dispenses/latest?asset=${encodeURIComponent(asset)}&count=0`, 'dispenses')
  const rows = useMemo(() => dispensePayments(past.items), [past.items])
  return <Growing title="Past sales" first={SOLD_ROWS} rows={useWithPending('dispense', rows, Infinity)} past={past} empty="No dispenser has sold any yet." worth="each" />
}

/** A list that starts short and goes on for as long as someone keeps asking, all the way back. */
function Growing({ first, rows, past, ...feed }: Omit<FeedProps, 'loading'> & { first: number; past?: { isLoading: boolean; older: boolean; fetching: boolean; load: () => void } }) {
  const [count, setCount] = useState(first)
  // New arrivals push older rows onto the next page, where they would show up twice.
  const all = useMemo(() => [...new Map(rows.map((r) => [r.key, r])).values()], [rows])
  const more = all.length > count || past?.older
  return (
    <div>
      <Feed {...feed} rows={all.slice(0, count)} loading={past?.isLoading ?? false} />
      {more && (
        <button
          type="button"
          disabled={past?.fetching}
          onClick={() => {
            setCount(count + MORE_ROWS)
            if (past?.older && all.length < count + MORE_ROWS * 2) past.load()
          }}
          className={`${FOOT} px-2`}
        >
          {past?.fetching ? 'Loading…' : 'Show more'}
        </button>
      )}
    </div>
  )
}

const NO_NODE = 'Could not reach the Counterparty node just now.'

/** Room for eighteen rows under two headings, however they are shared out. */
const SPLIT_ROWS = 18

/**
 * What is waiting for a block, and what just made it into one. The second list
 * keeps the tab useful when nothing is waiting, which is often.
 */
function Mempool() {
  const only = useContext(Only)
  const { entries, isLoading, upstreamOk } = useTradingMempool()
  const { rows: settled, loading } = useSettled()
  const wanted = useWanted()
  const waiting = useMemo(() => mempoolRows(entries).filter(wanted).slice(0, SPLIT_ROWS - 3), [entries, wanted])
  const held = new Set(entries.map((e) => e.tx_hash))
  const confirmed = settled.filter((r) => wanted(r) && !held.has(r.txHash)).slice(0, SPLIT_ROWS - Math.max(1, waiting.length))
  if (only) {
    // One asset's page can go weeks without a trade, so "just confirmed" there would be old news.
    return isLoading ? <Skeleton /> : <Feed rows={waiting} loading={false} empty={upstreamOk ? 'Nothing waiting for a block here. New trades in this asset show up within seconds.' : NO_NODE} />
  }
  if (isLoading || (loading && !confirmed.length)) return <Skeleton />
  return (
    <div className="space-y-5">
      <div>
        <Feed
          title="Waiting for a block"
          rows={waiting}
          loading={false}
          empty={upstreamOk ? 'No trades waiting right now. New ones show up here within seconds.' : NO_NODE}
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

const HEAD = 'hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 sm:flex'

interface FeedProps {
  /** Names the list where a tab holds more than one. */
  title?: string
  rows: FeedRow[]
  loading: boolean
  empty: string
  amount?: string
  /** What the money column is worth of: the whole trade, or one unit when nothing has been bought yet. */
  worth?: 'total' | 'each'
  status?: string
  /** Something to set between the rows, after the first `at` of them. */
  line?: { at: number; row: React.ReactNode }
}

/**
 * The tape. Read left to right it answers, in order: buy or sell, what, at
 * what price, how much, for how much in total, and when. New lines slide in.
 */
function Feed({ title, rows, loading, empty, amount = 'Amount', worth = 'total', status = 'Status', line }: FeedProps) {
  const now = useNow()
  const expected = useExpected(rows)
  const trade = useHomeTrade()
  const only = useContext(Only)
  const pickRow = useToPick()
  /** An order only joining the queue is there to be taken once its block arrives; any other waiting one is spoken for. */
  const toPick = (r: FeedRow) => pickRow(r.take && expected.get(r.key)?.will === 'list' ? { ...r, trade: r.take } : r)
  const usdPer = useUsdPer()
  const { quantity, price: readPrice, money } = useDisplayPreferences()
  const heading = title && <h3 className="text-base font-semibold text-zinc-200">{title}</h3>
  if (rows.length === 0 && !line) return loading ? <Skeleton /> : <>{heading && <div className="px-2">{heading}</div>}<Empty>{empty}</Empty></>

  return (
    <>
      {heading && <div className="flex h-10 items-center px-2 sm:hidden">{heading}</div>}
      <div className={HEAD}>
        {heading ? <div className="flex-1">{heading}</div> : <><span className="w-16">Type</span><span className="flex-1">{only ? 'From' : 'Asset'}</span></>}
        <span className="flex w-48 justify-end gap-1.5"><span>Price</span><span className="w-9" /></span>
        <span className="hidden w-26 shrink-0 text-right md:block">{amount}</span>
        <span className="w-24 text-right">{worth === 'each' ? 'Each' : 'Value'}</span>
        <span className="w-28 text-right">{status}</span>
      </div>
      <ul>
        {line?.at === 0 && line.row}
        {rows.map((r, i) => {
          const pool = isPool(r)
          // It never traded at this price, so it steps back behind the ones that did.
          const void_ = r.state === 'Cancelled' || r.state === 'Expired'
          const each = r.paid && r.amount ? r.paid.amount / r.amount : null
          const shown = r.paid && each != null ? readPrice(each, r.paid.asset) : null
          const rate = r.paid ? usdPer[r.paid.asset] : null
          const counted = worth === 'each' ? each : r.paid?.amount
          const value = rate != null && counted != null ? money(counted * rate, worth === 'each') : r.paid ? MISSING : null
          const exact = r.paid ? `${new BigNumber(counted ?? 0).decimalPlaces(8).toFormat()} ${r.paid.asset}` : undefined
          const price = shown && <><Digits>{shown.number}</Digits> <Unit>{shown.unit}</Unit></>
          return (
            <Fragment key={r.key}>
            <li className={`feed-row relative flex h-15 items-center gap-3 rounded-xl px-2 tabular-nums transition-colors hover:bg-zinc-800/60 sm:gap-4 ${trade?.pick?.key === r.key ? 'bg-zinc-800/60' : ''} ${void_ ? '[&>*:not(:last-child)]:opacity-45' : ''}`}>
              <span className={`hidden w-16 shrink-0 font-semibold sm:block ${TONE[r.tone]}`}>{r.verb}</span>
              {!only && <AssetArt asset={r.asset} className="size-9 rounded-lg" size={36} />}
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
                  {/* Naming the asset on every row of its own page would say nothing; who is trading it does. */}
                  {pool ? 'Pool' : only ? <span className="font-normal text-zinc-300">{formatAddress(r.source)}</span> : r.label}
                </Link>
                <span className="block truncate text-sm text-zinc-400 sm:hidden">
                  <span className={`font-medium ${TONE[r.tone]}`}>{r.verb}</span>{only && r.amount != null && ` ${quantity(r.amount)} at`}{price && <> {price}</>}
                </span>
              </div>
              <span className="hidden w-48 shrink-0 justify-end gap-1.5 whitespace-nowrap text-zinc-100 sm:flex" title={each == null || !r.paid ? undefined : `${new BigNumber(each).decimalPlaces(12).toFormat()} ${r.paid.asset}`}>{shown && <><span><Digits>{shown.number}</Digits></span>{/* XCP, BTC and sats share a width, so prices end in line from list to list. A longer name takes the room it needs from its own row only. */}<span className={`truncate text-zinc-500 ${shown.unit.length > 4 ? 'max-w-24' : 'w-9'}`}>{shown.unit}</span></>}</span>
              <span className="hidden w-26 shrink-0 text-right text-zinc-300 md:block" title={r.amount == null ? undefined : new BigNumber(r.amount).toFormat()}>{r.amount == null ? '' : quantity(r.amount)}</span>
              <span className="hidden w-24 shrink-0 text-right text-zinc-100 sm:block" title={exact}>{value}</span>
              {pool ? <span className="shrink-0 text-right text-sm text-zinc-400 sm:w-28"><span className="block text-base text-zinc-100 sm:hidden">{value}</span>Always open</span> : <a
                href={`https://www.xcp.io/tx/${r.txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`relative flex h-11 shrink-0 flex-col items-end justify-center text-sm sm:w-28 ${r.pending ? 'text-amber-400' : 'text-zinc-500'}`}
              >
                <span className="text-base text-zinc-100 sm:hidden">{value ?? (r.amount == null ? '' : quantity(r.amount))}</span>
                <span className="flex items-center gap-1.5"><Status row={r} now={now} expected={expected.get(r.key)} /></span>
              </a>}
            </li>
            {line && line.at === i + 1 && line.row}
            </Fragment>
          )
        })}
      </ul>
    </>
  )
}

const TONE = { buy: 'text-green-400', sell: 'text-red-400', plain: 'text-zinc-400' } as const

/** Where a row stands, and since when. An offer you could still take is the one that stands out. */
function Status({ row, now, expected }: { row: FeedRow; now: number; expected?: Expected }) {
  const word = row.pending ? (expected ? (expected.will === 'match' ? 'Matching' : 'Listing') : 'Pending') : row.state
  return (
    <>
      {/* Filled in when it is about to trade, a ring when it is only joining the queue. */}
      {row.pending && (expected?.will === 'list' ? <span aria-hidden className="size-2 rounded-full border-[1.5px] border-amber-400" /> : <LiveDot />)}
      {word && <span title={expected?.why} className={row.pending ? '' : row.offer ? 'text-zinc-100' : 'text-zinc-500'}>{word}</span>}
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
