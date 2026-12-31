'use client'

import { useMemo, useState } from 'react'
import BigNumber from 'bignumber.js'
import Image from 'next/image'
import Link from 'next/link'
import { useTradingMempool, type MempoolEntry } from '@/lib/hooks/useMempool'
import { useMatches } from '@/lib/hooks/useMatches'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { useDispensersLatest, useDispensesLatest } from '@/lib/hooks/useDispensersLatest'
import { useBtcPrice, useLatestBlock, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useNow } from '@/lib/hooks/useNow'
import { MISSING, splitZeros } from '@/lib/read-number'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { mempoolRows, type FeedRow } from '@/lib/live-feed'
import { marketPath } from '@/utils/pairs'
import { XCP_IMG_BASE } from '@/utils/constants'

const TAPE_ROWS = 14

/** The same soft panel the swap form sits in. */
export const PANEL = 'rounded-3xl bg-zinc-900/60 p-3 sm:p-5'

const TABS = ['Latest', 'Orders', 'Matches', 'Dispensers', 'Dispenses'] as const
type Tab = (typeof TABS)[number]

/** Where each feed carries on, in every currency. */
const MORE: Record<Tab, { label: string; href: string }> = {
  Latest: { label: 'More activity, every currency', href: '/mempool' },
  Orders: { label: 'All orders, every currency', href: '/explore/orders' },
  Matches: { label: 'All markets, every currency', href: '/explore/markets' },
  Dispensers: { label: 'All dispensers', href: '/explore/dispensers' },
  Dispenses: { label: 'All dispensers', href: '/explore/dispensers' },
}

/** Which pending transactions belong at the top of each feed. */
const PENDING: Partial<Record<Tab, MempoolEntry['kind']>> = {
  Orders: 'order',
  Matches: 'match',
  Dispensers: 'dispenser',
  Dispenses: 'dispense',
}

/**
 * What is happening, as it happens: everything waiting for a block, then the
 * four events people watch for. Each feed starts with its own pending
 * transactions, so a new order shows up here before it is on the chain.
 */
export function LiveActivity() {
  const { count } = useTradingMempool()
  const [tab, setTab] = useState<Tab>('Latest')
  return (
    <section aria-label="Live activity" className={`min-w-0 ${PANEL}`}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <TabRow label="Activity" value={tab} onChange={(t) => setTab(t as Tab)} tabs={TABS.map((t) => ({ id: t, label: t, count: t === 'Latest' ? count : 0 }))} />
        <BlockClock />
      </div>
      <div className="mt-2">
        {tab === 'Latest' && <MempoolStream limit={TAPE_ROWS} mainOnly />}
        {tab === 'Orders' && <Orders />}
        {tab === 'Matches' && <Matches />}
        {tab === 'Dispensers' && <Dispensers />}
        {tab === 'Dispenses' && <Dispenses />}
      </div>
      <Link href={MORE[tab].href} className="ml-2 mt-1 inline-flex h-11 items-center font-medium text-zinc-400 transition-colors hover:text-zinc-100">{MORE[tab].label}</Link>
    </section>
  )
}

/** A feed's settled rows under whatever of its kind is still waiting. */
function useWithPending(tab: Tab, settled: FeedRow[]): FeedRow[] {
  const { entries } = useTradingMempool()
  return useMemo(() => {
    const pending = mempoolRows(entries.filter((e) => e.kind === PENDING[tab]))
    const waiting = new Set(pending.map((r) => r.txHash))
    return [...pending, ...settled.filter((r) => !waiting.has(r.txHash))].filter(inMainCurrency).slice(0, TAPE_ROWS)
  }, [entries, settled, tab])
}

/**
 * The homepage is the XCP and BTC market. Pairs priced in anything else are a
 * few trades in a hundred, and their prices mean nothing to most readers;
 * Explore has them.
 */
const inMainCurrency = (row: FeedRow) => row.paid == null || row.paid.asset === 'XCP' || row.paid.asset === 'BTC'

const STATE: Record<string, string> = { open: 'Open', filled: 'Filled', cancelled: 'Cancelled', expired: 'Expired' }

function Orders() {
  const { orders, isLoading } = useLatestOrders('all', { includeTotal: false })
  const settled = useMemo(() => orders.map((o): FeedRow => {
    const buying = /^(buy|bid)$/i.test(o.side)
    return {
      key: o.tx_hash, txHash: o.tx_hash, pending: false, source: o.source, timestamp: o.block_time,
      verb: buying ? 'Buy' : 'Sell', tone: buying ? 'buy' : 'sell',
      asset: o.base_asset, label: o.base_asset_longname ?? o.base_asset, amount: o.amount,
      paid: { amount: o.price * o.amount, asset: o.quote_asset_longname ?? o.quote_asset },
      state: STATE[o.status], href: marketPath(o.pair),
    }
  }), [orders])
  return <Feed rows={useWithPending('Orders', settled)} loading={isLoading} empty="No orders to show right now." />
}

function useMatchRows() {
  const { matches, isLoading } = useMatches()
  const rows = useMemo(() => matches.map((m): FeedRow => ({
    key: m.key, txHash: m.txHash, pending: false, source: m.taker, timestamp: m.time,
    verb: m.side === 'buy' ? 'Buy' : 'Sell', tone: m.side,
    asset: m.base, label: m.baseLabel, amount: m.amount, paid: { amount: m.total, asset: m.quote },
  })), [matches])
  return { rows, isLoading }
}

function Matches() {
  const { rows, isLoading } = useMatchRows()
  return <Feed rows={useWithPending('Matches', rows)} loading={isLoading} empty="No matches to show right now." />
}

function Dispensers() {
  const { dispensers, isLoading } = useDispensersLatest({ status: 'open', includeTotal: false }, 40)
  const settled = useMemo(() => dispensers.map((d): FeedRow => {
    const label = d.asset_longname ?? d.asset
    return {
      key: d.tx_hash, txHash: d.tx_hash, pending: false, source: d.source, timestamp: d.block_time,
      verb: 'Sell', tone: 'sell', asset: d.asset, label, amount: d.give_remaining,
      paid: { amount: d.price * d.give_remaining, asset: 'BTC' },
      href: `/buy/${encodeURIComponent(label)}?address=${d.source}`,
    }
  }), [dispensers])
  return <Feed rows={useWithPending('Dispensers', settled)} loading={isLoading} empty="No open dispensers to show right now." amount="For sale" worth="each" />
}

function useDispenseRows() {
  const { dispenses, isLoading } = useDispensesLatest({ includeTotal: false }, 40)
  const rows = useMemo(() => dispenses.map((d): FeedRow => ({
    key: `${d.tx_hash}:${d.dispense_index}`, txHash: d.tx_hash, pending: false, source: d.destination, timestamp: d.block_time,
    verb: 'Buy', tone: 'buy', asset: d.asset, label: d.asset_longname ?? d.asset, amount: d.dispense_quantity,
    paid: { amount: d.quote_volume, asset: 'BTC' },
  })), [dispenses])
  return { rows, isLoading }
}

function Dispenses() {
  const { rows, isLoading } = useDispenseRows()
  return <Feed rows={useWithPending('Dispenses', rows)} loading={isLoading} empty="No dispenses to show right now." />
}

interface TabSpec { id: string; label: string; icon?: string; count?: number }

function TabRow({ label, tabs, value, onChange }: { label: string; tabs: TabSpec[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-3 flex min-w-0 max-w-[calc(100%+1.5rem)] items-center gap-5 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:max-w-full sm:gap-6 sm:px-0">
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
          className={`flex h-11 shrink-0 items-center gap-2 text-lg font-semibold tracking-tight transition-colors sm:text-xl ${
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
export function MempoolStream({ limit, mainOnly = false }: { limit: number; mainOnly?: boolean }) {
  const { entries, isLoading, upstreamOk } = useTradingMempool()
  const { rows: settled, loading } = useSettled()
  const pending = useMemo(() => mempoolRows(entries), [entries])
  // A trade can be in both feeds for a moment as its block lands.
  const waiting = new Set(pending.map((r) => r.txHash))
  const rows = [...pending, ...settled.filter((r) => !waiting.has(r.txHash))].filter((r) => !mainOnly || inMainCurrency(r)).slice(0, limit)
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

/** The chain's own heartbeat, beside the tabs it drives. */
export function BlockClock() {
  const block = useLatestBlock()
  const now = useNow()
  if (!block) return null
  return (
    <a
      href={`https://www.xcp.io/block/${block.height}`}
      target="_blank"
      rel="noopener noreferrer"
      className="ml-auto text-sm tabular-nums text-zinc-500 transition-colors hover:text-zinc-300"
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

const TONE = { buy: 'text-green-400', sell: 'text-red-400', plain: 'text-zinc-400' } as const

const HEAD = 'hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 sm:flex'

/**
 * The tape. Read left to right it answers, in order: buy or sell, what, at
 * what price, how much, for how much in total, and when. New lines slide in.
 */
function Feed({ rows, loading, empty, amount = 'Amount', worth = 'total' }: {
  rows: FeedRow[]
  loading: boolean
  empty: string
  amount?: string
  /** What the money column is worth of: the whole trade, or one unit when nothing has been bought yet. */
  worth?: 'total' | 'each'
}) {
  const now = useNow()
  const { quantity, price: readPrice, money } = useDisplayPreferences()
  const { xcpUsd } = useXcpPrice()
  const btcUsd = useBtcPrice()
  const usdPer: Record<string, number | null | undefined> = { XCP: xcpUsd, BTC: btcUsd }
  if (rows.length === 0) return loading ? <Skeleton /> : <Empty>{empty}</Empty>

  return (
    <>
      <div aria-hidden className={HEAD}>
        <span className="w-16">Type</span>
        <span className="flex-1">Asset</span>
        <span className="w-44 text-right">Price</span>
        <span className="hidden w-26 shrink-0 text-right md:block">{amount}</span>
        <span className="w-24 text-right">{worth === 'each' ? 'Each' : 'Value'}</span>
        <span className="w-24 text-right">Status</span>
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
            <li key={r.key} className="feed-row relative flex h-15 items-center gap-3 rounded-xl px-2 tabular-nums transition-colors hover:bg-zinc-800/60 sm:gap-4">
              <span className={`hidden w-16 shrink-0 font-semibold sm:block ${TONE[r.tone]}`}>{r.verb}</span>
              <AssetArt asset={r.asset} className="size-9 rounded-lg" size={36} />
              <div className="min-w-0 flex-1">
                <Link href={r.href ?? `/${encodeURIComponent(r.label)}`} className="block truncate font-medium text-zinc-100">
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
              <span className="shrink-0 text-right text-zinc-100 sm:hidden">{value ?? (r.amount == null ? '' : quantity(r.amount))}</span>
              <a
                href={`https://www.xcp.io/tx/${r.txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`relative flex h-11 w-10 shrink-0 items-center justify-end gap-2 text-sm hover:text-zinc-100 sm:w-24 ${r.pending ? 'text-amber-400' : 'text-zinc-500'}`}
              >
                {r.pending ? <><LiveDot /><span className="hidden sm:inline">Pending</span></> : r.state && <span className="hidden text-zinc-400 sm:inline">{r.state}</span>}
                {age(r.timestamp, now)}
              </a>
            </li>
          )
        })}
      </ul>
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

/** Settled trades from both venues, newest first. */
function useSettled() {
  const matches = useMatchRows()
  const dispenses = useDispenseRows()
  const rows = useMemo(
    () => [...matches.rows, ...dispenses.rows].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)),
    [matches.rows, dispenses.rows],
  )
  return { rows, loading: matches.isLoading || dispenses.isLoading }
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
