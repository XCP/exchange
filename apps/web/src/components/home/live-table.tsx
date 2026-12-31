'use client'

import { createContext, useContext, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import BigNumber from 'bignumber.js'
import Image from 'next/image'
import Link from 'next/link'
import { HistoryGate, Pager, PER_PAGE, type Place } from '@/components/home/history-pager'
import { PoolFacts, usePoolRows } from '@/components/home/pool-tab'
import { plainClick, useHomeTrade } from '@/components/home/trade-state'
import { Empty, ListFoot, MORE_BUTTON, ShowMore, Waiting } from '@/components/list-parts'
import { TxDialog, type Opened } from '@/components/home/tx-dialog'
import { useToPick, useUsdPer } from '@/components/home/use-pick'
import { useTradingMempool, type MempoolEntry } from '@/lib/hooks/useMempool'
import { useMatches } from '@/lib/hooks/useMatches'
import { useAssetPoolVenue, type PoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useAssetActivity } from '@/lib/hooks/useAssetActivity'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import type { AssetTrade } from '@/lib/hooks/useAssetTrades'
import { useAssetSummary } from '@/lib/hooks/useAssetSummary'
import { useFullHistory } from '@/lib/hooks/useFullHistory'
import { useHistory } from '@/lib/hooks/useHistory'
import { useRateThen, type RateThen } from '@/lib/hooks/useRateThen'
import { useHistoryPage, useHistoryTotal } from '@/lib/hooks/useHistoryPage'
import { useLatestOrders, type LatestOrder } from '@/lib/hooks/useLatestOrders'
import { useDispensersLatest, useDispensesLatest, type LatestDispense, type LatestDispenser } from '@/lib/hooks/useDispensersLatest'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { useExpected } from '@/lib/hooks/useExpected'
import { useNow } from '@/lib/hooks/useNow'
import { MISSING, splitZeros } from '@/lib/read-number'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { dispensePayments, everyOrder, openDispensers, openOrders, pastOrders } from '@/lib/open-offers'
import { age } from '@/lib/age'
import { mempoolRows, type FeedRow } from '@/lib/live-feed'
import type { Expected } from '@/lib/expected-match'
import { isPool, poolLadder } from '@/lib/pool-offers'
import { orderBook } from '@/lib/order-book'
import { planFromLink } from '@/lib/trade-link'
import { repeatTrade } from '@/lib/trade-plan'
import { canTake } from '@/lib/tx-details'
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
export type Tab = (typeof TABS)[number]

/**
 * XCP itself sells through dispensers: 2,577 sales in the year to the end of
 * 2026, against two through orders. Its orders are mostly wishes, and its
 * matches are every other asset's told backwards, so its page has neither.
 */
const XCP_TABS: readonly Tab[] = ['Dispensers', 'Mempool']

/** Where each feed carries on, in every currency. */
const MORE: Partial<Record<Tab, { label: string; href: string }>> = {
  Orders: { label: 'All orders', href: '/explore/orders' },
  Matches: { label: 'All matches', href: '/explore/orders#matches' },
  Dispensers: { label: 'All dispensers', href: '/explore/dispensers' },
  Pool: { label: 'All pools', href: '/explore/pools' },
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
 * new order shows up here before it is on the chain. `beside` is what goes next
 * to them, which can depend on the list that is open.
 */
export function LiveActivity({ asset, beside, above }: { asset?: string; beside?: (tab: Tab) => React.ReactNode; above?: React.ReactNode }) {
  const { entries } = useTradingMempool()
  const count = asset ? mempoolRows(entries).filter((r) => r.asset === asset).length : entries.length
  const own: readonly Tab[] = asset === 'XCP' ? XCP_TABS : TABS
  const [picked, setTab] = useState<Tab | null>(null)
  const asked = useHash()
  const [heard, setHeard] = useState('')
  // A link can ask for one of the lists by name, as in /#mempool.
  if (asked !== heard) {
    setHeard(asked)
    const named = own.find((t) => `#${t.toLowerCase()}` === asked)
    if (named) setTab(named)
  }
  const start = useFirstTab(asset, own[0])
  // Settled once, so an order arriving later does not pull the list out from under someone reading it.
  if (picked == null && start) setTab(start)
  const tab = picked ?? start ?? own[0]
  const [extra, setExtra] = useState(0)
  const all = MORE[tab]
  const open = (t: Tab) => { setTab(t); setExtra(0) }
  const venue = usePoolOf(asset ?? null)
  const trade = useHomeTrade()
  const version = trade?.version ?? 0
  const [followed, setFollowed] = useState(version)
  // Follow each pick once, so the tabs stay free to be changed afterwards.
  if (version !== followed) {
    setFollowed(version)
    if (trade?.pick?.tab && own.includes(trade.pick.tab)) setTab(trade.pick.tab)
  }
  return (
    <>
    <div className="min-w-0 space-y-4">
    {above}
    <section id="activity" aria-label="Live activity" className={`relative min-w-0 scroll-mt-24 ${PANEL}`}>
      <span id="mempool" className="absolute -top-24" />
      <TabRow
        label="Activity"
        value={tab}
        onChange={(t) => open(t as Tab)}
        tabs={own.filter((t) => t !== 'Pool' || venue).map((t) => (t === 'Mempool' ? { id: t, label: t, count, end: true } : { id: t, label: t }))}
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
      {!asset && all && (
        <ListFoot>
          {TAPE_ROWS + extra < MOST_ROWS && <ShowMore onClick={() => setExtra(extra + MORE_ROWS)} />}
          <Link href={all.href} className={`${MORE_BUTTON} ${TAPE_ROWS + extra < MOST_ROWS ? '' : 'flex-1'}`}>{all.label}</Link>
        </ListFoot>
      )}
    </section>
    </div>
    {beside?.(tab)}
    </>
  )
}

const onHash = (heard: () => void) => { window.addEventListener('hashchange', heard); return () => window.removeEventListener('hashchange', heard) }
const useHash = () => useSyncExternalStore(onHash, () => window.location.hash, () => '')

/** An asset's page opens on whichever list has something to take; null while that is not known. */
function useFirstTab(asset: string | undefined, usual: Tab): Tab | null {
  const orders = useLatestOrders('open', { baseAsset: asset, includeTotal: false })
  const dispensers = useDispensersLatest({ asset, status: 'open', includeTotal: false }, asset ? 200 : 40)
  const pool = useAssetPoolVenue(asset && asset !== 'XCP' ? asset : null)
  const past = useAssetActivity(asset)
  const { entries } = useTradingMempool()
  const height = useLatestBlock()?.height ?? null
  if (!asset || usual !== 'Orders') return usual
  if (pool.preferred || openOrders(orders.orders, height).length > 0 || entries.some((e) => e.kind === 'order' && (e.give_asset === asset || e.get_asset === asset))) return usual
  if (orders.isLoading || dispensers.isLoading || pool.isLoading || past.isLoading) return null
  if (openDispensers(dispensers.dispensers).length > 0) return 'Dispensers'
  // With nothing open anywhere, the list with a past beats an empty one.
  return !past.days.some((d) => d.orders_placed) && past.days.some((d) => d.dispensers_created || d.dispenses) ? 'Dispensers' : usual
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

/** Set on the pages that list everything there is, or everything of one address, which it then names. */
const Whole = createContext<boolean | string>(false)

/** On an asset's page, everything about it, whatever it is priced in. */
function useWanted(): (row: FeedRow) => boolean {
  const only = useContext(Only)
  const whole = useContext(Whole)
  return useMemo(() => (only ? (r: FeedRow) => r.asset === only : typeof whole === 'string' ? (r: FeedRow) => r.source === whole : whole ? () => true : inMainCurrency), [only, whole])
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
  return only ? <AssetOrders asset={only} /> : <Feed rows={all} loading={isLoading} room={TAPE_ROWS} empty="No open orders" amount="Left" />
}

/** Sets the form up for the first of its kind, from a list that has none. */
function Start({ asset, way, side = 'buy', children }: { asset: string; way: 'limit' | 'btc'; side?: 'buy' | 'sell'; children: ReactNode }) {
  const trade = useHomeTrade()
  const { info } = useAssetInfo(asset)
  const plan = planFromLink(new URLSearchParams({ side, way }), asset, info?.asset_longname ?? asset)
  if (!trade || !plan) return null
  return <button type="button" onClick={() => trade.use({ key: `start:${way}`, plan, summary: '' })} className={MORE_BUTTON}>{children}</button>
}

/** One asset's orders: what is open, then how the latest ones before that ended. */
/** Set where lists stand one above the other, so a long currency name in one moves the prices of both. */
const Wide = createContext(false)
const isWide = (r: FeedRow) => (r.paid?.asset.length ?? 0) > 4

function AssetOrders({ asset: only }: { asset: string }) {
  const { rows, isLoading } = useOrderRows()
  const path = `/orders/latest?exact=1&base_asset=${encodeURIComponent(only)}`
  const past = useHistory<LatestOrder>(`${path}&count=0`, 'orders')
  const ended = useMemo(() => pastOrders(past.items).filter((r) => r.asset === only), [past.items, only])
  const height = useLatestBlock()?.height ?? null
  const total = useHistoryTotal(past.older || ended.length > PAST_ROWS ? path : null)
  const venue = usePoolOf(only)
  const all = useWithPending('order', rows, 200)
  const divisible = useAssetInfo(only).info?.divisible
  if ((isLoading && !all.length) || past.isLoading) return <Waiting short rows={PAST_ROWS} />
  if (!all.length && !ended.length && !venue) return <Empty action={<Start asset={only} way="limit">Place an order</Start>}>No orders yet</Empty>
  const wide = all.some(isWide) || ended.some(isWide)
  const history = ended.length > 0 && (
    <Past<LatestOrder>
      title="Past orders" allTitle="Every order" what="orders" status="Status, placed" first={PAST_ROWS} rows={ended} past={past} empty="None"
      path={path} field="orders" total={total} toRows={(o) => everyOrder(o, height)}
    />
  )
  if (venue?.counter_asset === 'XCP' && venue.asset_reserve > 0) {
    const ladder = poolLadder(only, only, venue, divisible ?? true, all)
    const { above, below, others } = orderBook([...all, ...ladder], venue.counter_reserve / venue.asset_reserve, OPEN_ORDERS + ladder.length)
    return (
      <Wide value={wide}><div className="space-y-5">
        <div><Feed title="Open now" rows={[...above, ...below]} loading={false} empty="" amount="Left" /></div>
        {others.length > 0 && <div><Feed title="Open, priced in something else" rows={others} loading={false} empty="" amount="Left" /></div>}
        {history}
      </div></Wide>
    )
  }
  return (
    <Wide value={wide}><div className="space-y-5">
      <Growing title="Open now" first={OPEN_ORDERS} rows={all} empty="None" amount="Left" />
      {history}
    </div></Wide>
  )
}

/** What the asset's pool holds, and everything that has gone through it. */
function Pool({ asset, venue }: { asset: string; venue: PoolVenue }) {
  const { rows, isLoading } = usePoolRows(asset, venue)
  return (
    <>
      <PoolFacts asset={asset} venue={venue} />
      <div className="mt-2"><Growing first={TAPE_ROWS - 2} rows={rows} past={{ isLoading, older: false, fetching: false, load: () => {} }} empty="No trades yet" /></div>
    </>
  )
}

/** Everything that has gone through one pool, for the page about it. */
export function PoolTape({ asset, lpAsset, against }: { asset: string; lpAsset: string; against: string }) {
  const { rows, isLoading } = usePoolRows(asset, { lp_asset: lpAsset, counter_asset: against })
  return <Only value={asset}><Growing first={TAPE_ROWS} rows={rows} past={{ isLoading, older: false, fetching: false, load: () => {} }} empty="No trades yet" /></Only>
}

function useMatchRows() {
  const { matches, isLoading } = useMatches(useContext(Extra) ? MOST_ROWS : 40)
  const rows = useMemo(() => matches.map((m): FeedRow => ({
    key: m.key, kind: 'match', txHash: m.txHash, pending: false, offer: false, state: 'Completed', source: m.taker, timestamp: m.time,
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
  return only ? <AssetMatches asset={only} /> : <Feed rows={all} loading={isLoading} room={TAPE_ROWS} empty="No matches" />
}

function AssetMatches({ asset }: { asset: string }) {
  const path = `/asset/${encodeURIComponent(asset)}/trades?venue=dex`
  const past = useHistory<AssetTrade>(path, 'trades')
  const { trades: total } = useAssetSummary(asset)
  const toRows = (trades: AssetTrade[]) => trades.map((t): FeedRow => ({
    key: `trade:${t.kind}:${t.id}`, kind: 'match', txHash: t.tx_hash, pending: false, offer: false, state: 'Completed', source: t.counterparty, timestamp: t.block_time,
    verb: t.side === 'buy' ? 'Buy' : 'Sell', tone: t.side,
    asset, label: asset, amount: t.amount, paid: { amount: t.price * t.amount, asset: t.quote_asset },
    trade: repeatTrade({ side: t.side, asset, quote: t.quote_asset }),
  }))
  return <Past<AssetTrade> kind="match" what="matches" first={TAPE_ROWS} rows={useWithPending('match', toRows(past.items), Infinity)} past={past} empty="No matches yet" path={path} field="trades" total={total} toRows={toRows} />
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
  if ((open.isLoading && !openRows.length) || (sold.isLoading && !soldRows.length)) return <Waiting short={only != null} rows={only ? PAST_ROWS : TAPE_ROWS} />
  if (only && !openRows.length && !soldRows.length) return <Empty action={<Start asset={only} way="btc" side="sell">Sell for BTC</Start>}>No dispensers yet</Empty>
  if (only) {
    return (
      <div className="space-y-5">
        <Growing title="Open now" first={OPEN_ROWS} rows={openRows} empty="None" amount="Left" worth="each" />
        {soldRows.length > 0 && <PastSales asset={only} />}
      </div>
    )
  }
  return (
    <div className="space-y-5">
      <div><Feed title="Open now" rows={openRows} loading={false} empty="None" amount="Left" worth="each" /></div>
      <div><Feed title="Just sold" rows={soldRows} loading={false} empty="None" worth="each" /></div>
    </div>
  )
}

function PastSales({ asset }: { asset: string }) {
  const path = `/dispenses/latest?exact=1&asset=${encodeURIComponent(asset)}`
  const past = useHistory<LatestDispense>(`${path}&count=0`, 'dispenses')
  const rows = useMemo(() => dispensePayments(past.items), [past.items])
  const total = useHistoryTotal(past.older || rows.length > SOLD_ROWS ? path : null)
  return (
    <Past<LatestDispense>
      title="Past sales" kind="dispense" what="sales" first={SOLD_ROWS} rows={useWithPending('dispense', rows, Infinity)} past={past} empty="None" worth="each"
      path={path} field="dispenses" total={total} toRows={dispensePayments}
    />
  )
}

/** How many times a list grows for everyone before the rest of it is for holders of the pass. */
const FREE_CLICKS = 3

interface PastProps<T> extends Omit<FeedProps, 'loading'> {
  /** What the list is called once it holds everything rather than the latest. */
  allTitle?: string
  /** What it is a list of, for counting them. */
  what: string
  first: number
  past: ReturnType<typeof useHistory<T>>
  path: string
  field: string
  total: number | null
  toRows: (items: T[]) => FeedRow[]
  /** Where in it to be, when that is kept in the page's address. */
  place?: Place
  /** Transactions still waiting that belong at the top of it. */
  kind?: MempoolEntry['kind']
}

/** What is over. Everyone can look back a good way; holders of the pass can go to any page of it. */
function Past<T>({ allTitle, what, first, rows, past, path, field, total, toRows, kind, place, ...feed }: PastProps<T>) {
  const { access, retry } = useFullHistory()
  const rateThen = useRateThen()
  // Before there is a pass, whole lists are still paged for everyone, and the short ones just keep growing.
  const paged = access === 'holder' || (access === 'free' && place != null)
  if (paged && total != null && total > first) {
    return <Paged<T> {...feed} rateThen={rateThen} title={allTitle ?? feed.title} what={what} path={path} field={field} total={total} toRows={toRows} kind={kind} place={place} />
  }
  return (
    <Growing
      {...feed} rateThen={rateThen} first={first} rows={rows} past={past}
      most={access === 'holder' || access === 'free' ? undefined : first + FREE_CLICKS * MORE_ROWS}
      beyond={<HistoryGate access={access} total={total} what={what} onRetry={retry} />}
    />
  )
}

/**
 * A whole list of offers, a numbered page at a time. Unlike the histories this
 * is open to everyone: it is what there is to trade.
 */
export function AllOffers<T>({ total, ...list }: Omit<Parameters<typeof Paged<T>>[0], 'total'> & { total: number | null }) {
  return <Whole value><Paged<T> {...list} total={total ?? 0} /></Whole>
}

/** What one address has on offer. Its own, so there is nothing to take: a row leads to the asset. */
export function OwnOffers({ kind, address }: { kind: 'order' | 'dispenser'; address: string }) {
  const height = useLatestBlock()?.height ?? null
  const path = `/${kind}s/latest?${new URLSearchParams({ status: 'open', source: address, include_hidden: '1', ...(kind === 'order' && { fillable: '1' }) })}`
  const total = useHistoryTotal(path)
  const own = (rows: FeedRow[]) => rows.map((r) => ({ ...r, href: `/${encodeURIComponent(r.label)}`, trade: undefined }))
  const list = { path, total: total ?? 0, kind, amount: 'Left' }
  return (
    <Whole value={address}>
      {kind === 'order'
        ? <Paged<LatestOrder> {...list} what="open orders" field="orders" toRows={(o) => own(openOrders(o, height))} empty="No open orders" />
        : <Paged<LatestDispenser> {...list} what="dispensers" field="dispensers" worth="each" toRows={(d) => own(openDispensers(d))} empty="No open dispensers" />}
    </Whole>
  )
}

/** A whole history, for as long as someone keeps asking, and by the page for holders of the pass. */
export function AllPast<T>({ path, field, toRows, ...list }: Omit<PastProps<T>, 'rows' | 'past' | 'total' | 'first'>) {
  const past = useHistory<T>(`${path}${path.includes('?') ? '&' : '?'}count=0`, field)
  const rows = useMemo(() => toRows(past.items), [toRows, past.items])
  const total = useHistoryTotal(path)
  return <Whole value><Past<T> {...list} path={path} field={field} toRows={toRows} rows={rows} past={past} total={total} first={PER_PAGE[0]} /></Whole>
}

function Paged<T>({ what, path, field, total, toRows, kind, place, ...feed }: Pick<PastProps<T>, 'what' | 'path' | 'field' | 'toRows' | 'kind' | 'place'> & Omit<FeedProps, 'loading' | 'rows'> & { total: number }) {
  const own = useState({ page: 1, per: PER_PAGE[0] as number })
  const [at, setAt] = place ?? own
  const { per } = at
  // An old link can point past the end of a list that has since got shorter.
  const page = total > 0 ? Math.min(at.page, Math.ceil(total / per)) : at.page
  const top = useRef<HTMLDivElement>(null)
  const { items, loading, failed, retry } = useHistoryPage<T>(path, field, page, per)
  const settled = toRows(items)
  const live = useWithPending(kind ?? 'match', settled, Infinity)
  const go = (to: number) => {
    setAt({ page: to, per })
    // Pages differ in length, so the buttons move; start each one from its first row.
    if ((top.current?.getBoundingClientRect().top ?? 0) < 0) top.current?.scrollIntoView({ block: 'start' })
  }
  return (
    <div ref={top} className="scroll-mt-28 sm:scroll-mt-20">
      <div aria-busy={loading} className={`transition-opacity ${loading && items.length ? 'opacity-50' : ''}`}>
        {!(failed && !items.length) && <Feed {...feed} rows={page === 1 && kind ? live : settled} loading={loading} room={per} />}
      </div>
      {failed && !loading && <p className="px-2 py-3 text-amber-300">Could not load this page. <button type="button" onClick={retry} className="font-medium underline underline-offset-4">Try again</button></p>}
      {total > 0 && <Pager
        page={page} per={per} total={total} what={what} onPage={go}
        // Stay with the rows being read, whatever page they are on now.
        onPer={(next) => setAt({ page: Math.floor(((page - 1) * per) / next) + 1, per: next })}
      />}
    </div>
  )
}

/** A list that starts short and goes on for as long as someone keeps asking, all the way back. */
function Growing({ first, rows, past, most = Infinity, beyond, ...feed }: Omit<FeedProps, 'loading'> & { first: number; /** Where it stops growing, and what stands there. */ most?: number; beyond?: React.ReactNode; past?: { isLoading: boolean; older: boolean; fetching: boolean; load: () => void } }) {
  const [count, setCount] = useState(first)
  // New arrivals push older rows onto the next page, where they would show up twice.
  const all = useMemo(() => [...new Map(rows.map((r) => [r.key, r])).values()], [rows])
  const more = all.length > count || past?.older
  return (
    <div>
      <Feed {...feed} rows={all.slice(0, count)} loading={past?.isLoading ?? false} room={first} />
      {more && count >= most ? beyond : more && (
        <ListFoot>
          <ShowMore
            loading={past?.fetching}
            onClick={() => {
              setCount(count + MORE_ROWS)
              if (past?.older && all.length < count + MORE_ROWS * 2) past.load()
            }}
          />
        </ListFoot>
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
    return isLoading ? <Waiting short rows={2} /> : <Feed rows={waiting} loading={false} empty={upstreamOk ? 'Nothing pending' : NO_NODE} />
  }
  if (isLoading || (loading && !confirmed.length)) return <Waiting rows={TAPE_ROWS} />
  return (
    <div className="space-y-5">
      <div>
        <Feed
          title="Waiting for a block"
          rows={waiting}
          loading={false}
          empty={upstreamOk ? 'None' : NO_NODE}
        />
      </div>
      <div><Feed title="Just confirmed" rows={confirmed} loading={false} empty="None" /></div>
    </div>
  )
}

export interface TabSpec { id: string; label: string; icon?: string; count?: number; /** Set apart, at the far end of the row. */ end?: boolean }

export function TabRow({ label, tabs, value, onChange }: { label: string; tabs: TabSpec[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-3 flex min-w-0 max-w-[calc(100%+1.5rem)] items-center gap-3 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:max-w-full sm:gap-6 sm:px-2">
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
      <Feed rows={rows} loading={isLoading || loading} empty="None" />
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

/** The chain's own heartbeat. */
export function BlockClock() {
  const block = useLatestBlock()
  const now = useNow()
  if (!block) return null
  return (
    <a
      href={`https://www.xcp.io/block/${block.height}`}
      target="_blank"
      rel="noopener noreferrer"
      className="transition-colors hover:text-zinc-100"
    >
      Block <span className="font-medium text-zinc-100">{block.height.toLocaleString('en-US')}</span>
      {now > 0 && <span className="text-zinc-500"> {age(block.timestamp, now)}</span>}
    </a>
  )
}

export function AssetArt({ asset, className, size }: { asset: string; className: string; size: number }) {
  const [broken, setBroken] = useState(false)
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
      // These two are logos with see-through corners, not pictures to frame.
      className={`shrink-0 object-cover ${asset === 'XCP' || asset === 'BTC' ? '' : 'bg-zinc-900'} ${className}`}
    />
  )
}

const HEAD = 'hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 lg:flex'

interface FeedProps {
  /** Names the list where a tab holds more than one. */
  title?: string
  rows: FeedRow[]
  loading: boolean
  /** How many rows to leave room for while they load. */
  room?: number
  empty: ReactNode
  /** What to do about that. */
  action?: ReactNode
  /** For trades long done, what the currency was worth on the day. */
  rateThen?: RateThen
  amount?: string
  /** What the money column is worth of: the whole trade, or one unit when nothing has been bought yet. */
  worth?: 'total' | 'each'
  status?: string
}

/**
 * The tape. Read left to right it answers, in order: buy or sell, what, at
 * what price, how much, for how much in total, and when. New lines slide in.
 */
function Feed({ title, rows, loading, room = 6, empty, action, amount = 'Amount', worth = 'total', status = 'Status', rateThen }: FeedProps) {
  const now = useNow()
  const expected = useExpected(rows)
  const trade = useHomeTrade()
  const only = useContext(Only)
  const pickRow = useToPick()
  const [opened, setOpened] = useState<Opened | null>(null)
  const look = (r: FeedRow) => setOpened({ row: r, expected: expected.get(r.key) })
  /** An order only joining the queue is there to be taken once its block arrives; any other waiting one is spoken for. */
  const toPick = (r: FeedRow) => pickRow(r.take && expected.get(r.key)?.will === 'list' ? { ...r, trade: r.take } : r)
  const usdPer = useUsdPer()
  const { quantity, price: readPrice, money } = useDisplayPreferences()
  /** Room for the longest currency in the list, given to every row, so prices end in line whatever they are in. */
  const shared = useContext(Wide)
  const wide = shared || rows.some(isWide)
  const unitWidth = wide ? 'w-22' : 'w-9'
  // Names need the room on a list of many assets; addresses, on one asset's own page, are all one short length.
  const priceWidth = only ? (wide ? 'w-54' : 'w-48') : wide ? 'w-54' : 'w-42'
  const amountWidth = only ? 'w-26' : 'w-22'
  const heading = title && <h3 className="text-base font-semibold text-zinc-200">{title}</h3>
  if (rows.length === 0) return loading ? <Waiting short={only != null} rows={room} /> : heading ? <div className="flex h-12 items-center justify-between gap-4 px-2 text-zinc-500">{heading}{empty}</div> : <Empty action={action}>{empty}</Empty>

  return (
    <>
      {heading && <div className="flex h-10 items-center px-2 lg:hidden">{heading}</div>}
      <div className={HEAD}>
        {heading ? <div className="flex-1">{heading}</div> : <><span className="w-10">Type</span><span className="flex-1">{only ? 'From' : 'Asset'}</span></>}
        <span className={`flex ${priceWidth} justify-end gap-1.5`}><span>Price</span><span className={unitWidth} /></span>
        <span className={`hidden ${amountWidth} shrink-0 text-right lg:block`}>{amount}</span>
        <span className="w-22 text-right" title={rateThen && 'In dollars on the day'}>{worth === 'each' ? 'Each' : 'Value'}</span>
        <span className="w-28 text-right">{status}</span>
        <span className="w-5" />
      </div>
      <ul>
        {rows.map((r) => {
          const pool = isPool(r)
          // It never traded at this price, so it goes grey, colour included, and leaves the ones that did to stand out.
          const void_ = r.state === 'Cancelled' || r.state === 'Expired'
          const ink = void_ ? 'text-zinc-400' : 'text-zinc-100'
          const each = r.paid && r.amount ? r.paid.amount / r.amount : null
          const shown = r.paid && each != null ? readPrice(each, r.paid.asset) : null
          const rate = !r.paid ? null : rateThen ? rateThen(r.timestamp, r.paid.asset) : usdPer[r.paid.asset]
          const counted = worth === 'each' ? each : r.paid?.amount
          const value = rate != null && counted != null ? money(counted * rate, worth === 'each') : r.paid && rate !== undefined ? MISSING : null
          const exact = r.paid ? `${new BigNumber(counted ?? 0).decimalPlaces(8).toFormat()} ${r.paid.asset}` : undefined
          const price = shown && <><Digits>{shown.number}</Digits> <Unit>{shown.unit}</Unit></>
          return (
            <li key={r.key} className={`feed-row relative flex h-15 items-center gap-3 ${only ? 'lg:h-12' : ''} rounded-xl px-2 tabular-nums transition-colors hover:bg-zinc-800/60 lg:gap-4 ${trade?.pick?.key === r.key ? 'bg-zinc-800/60' : ''}`}>
              <span className={`hidden w-10 shrink-0 font-semibold lg:block ${void_ ? 'text-zinc-400' : TONE[r.tone]}`}>{r.verb}</span>
              {!only && <AssetArt asset={r.asset} className="size-9 rounded-lg" size={36} />}
              <div className="min-w-0 flex-1">
                <Link
                  href={r.href ?? `/${encodeURIComponent(r.label)}`}
                  onClick={(e) => {
                    if (!trade || !plainClick(e)) return
                    // On an asset's own page there is nothing more to say about the asset, so what
                    // is over opens up, and only what can still be taken goes in the form.
                    if (only && r.txHash && !(canTake(r, expected.get(r.key)?.will) && toPick(r))) {
                      e.preventDefault()
                      look(r)
                      return
                    }
                    const pick = toPick(r)
                    // Several things sold as one cannot be asked for again, but are still worth a look without leaving the page.
                    if (!pick && !r.txHash) return
                    e.preventDefault()
                    if (!pick) return look(r)
                    trade.choose(pick, rows.map(toPick).filter((p) => p !== null))
                  }}
                  className={`block truncate font-medium ${ink}`}>
                  <span aria-hidden className="absolute inset-0" />
                  {/* Naming the asset on every row of its own page would say nothing; who is trading it does. */}
                  {pool ? 'Liquidity Pool' : only ? <span className={`font-normal ${void_ ? '' : 'text-zinc-300'}`}>{formatAddress(r.source)}</span> : r.label}
                </Link>
                <span className="block truncate text-sm text-zinc-400 lg:hidden">
                  <span className={`font-medium ${void_ ? '' : TONE[r.tone]}`}>{r.verb}</span>{only && r.amount != null && ` ${quantity(r.amount)}${price ? ' at' : ''}`}{price ? <span className="[&_[data-zeros]]:hidden"> {price}</span> : r.bundle && `, bundle of ${r.bundle}`}
                </span>
              </div>
              <span className={`hidden ${priceWidth} shrink-0 justify-end gap-1.5 whitespace-nowrap lg:flex ${ink}`} title={each == null || !r.paid ? undefined : `${new BigNumber(each).decimalPlaces(12).toFormat()} ${r.paid.asset}`}>{shown && <><span><Digits>{shown.number}</Digits></span><span className={`truncate text-zinc-500 ${unitWidth}`}>{shown.unit}</span></>}{r.bundle && <span className="pr-10.5 text-sm text-zinc-500" title={`One payment bought ${r.bundle} different tokens, so none has a price of its own`}>Bundle of {r.bundle}</span>}</span>
              <span className={`hidden ${amountWidth} shrink-0 text-right lg:block ${void_ ? 'text-zinc-400' : 'text-zinc-300'}`} title={r.amount == null ? undefined : new BigNumber(r.amount).toFormat()}>{r.amount == null ? '' : quantity(r.amount)}</span>
              <span className={`hidden w-22 shrink-0 text-right lg:block ${ink}`} title={exact}>{value}</span>
              <span className={`flex shrink-0 flex-col items-end justify-center text-sm lg:w-28 ${r.pending ? 'text-amber-400' : 'text-zinc-500'}`}>
                <span className={`text-base lg:hidden ${ink}`}>{value ?? (r.amount == null ? '' : quantity(r.amount))}</span>
                <span className="flex items-center gap-1.5">{pool ? 'Available' : <Status row={r} now={now} expected={expected.get(r.key)} />}</span>
              </span>
              {r.txHash ? (
                <button type="button" aria-label="Details" title="Details" onClick={() => look(r)} className="relative -my-3 -mr-2 flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:text-zinc-50 focus-visible:text-zinc-50 lg:-mx-2 [.feed-row:hover_&:not(:hover)]:text-zinc-400">
                  <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="8" r="6.25" /><path d="M8 7.5v3.25M8 5.25v.01" /></svg>
                </button>
              ) : <span className="hidden w-5 shrink-0 lg:block" />}
            </li>
          )
        })}
      </ul>
      {opened && <TxDialog opened={opened} pick={trade ? toPick(opened.row) : null} onUse={(p) => trade?.choose(p)} onClose={() => setOpened(null)} />}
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
      {word && <span title={expected?.why} className={row.pending ? '' : row.offer || (row.kind === 'order' && row.state === 'Filled') ? 'text-zinc-100' : 'text-zinc-400'}>{word}</span>}
      <span className={row.pending ? '' : 'text-zinc-500'}>{age(row.timestamp, now)}</span>
    </>
  )
}

/** A price with its placeholder zeros stepped back, so the eye lands on the digits that differ. */
export function Digits({ children }: { children: string }) {
  const [before, digits, after] = splitZeros(children)
  return <>{before && <span className="text-zinc-500">{before}</span>}{digits}{after && <span data-zeros className="text-zinc-500">{after}</span>}</>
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
export function Change({ value }: { value: number | null }) {
  if (value == null) return <span className="text-zinc-600">–</span>
  const flat = Math.abs(value) < 0.05
  return (
    <span className={`inline-flex items-center gap-1 font-medium ${flat ? 'text-zinc-400' : value > 0 ? 'text-green-400' : 'text-red-400'}`}>
      {!flat && (
        <svg aria-hidden viewBox="0 0 10 8" className={`h-2 w-2.5 fill-current ${value < 0 ? 'rotate-180' : ''}`}><path d="M5 0l5 8H0z" /></svg>
      )}
      <span className="sr-only">{flat ? 'unchanged' : value > 0 ? 'up' : 'down'}</span>
      {Math.abs(value).toFixed(Math.abs(value) >= 100 ? 0 : 1)}%
    </span>
  )
}

