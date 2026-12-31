'use client'

import { useMemo, useState } from 'react'
import BigNumber from 'bignumber.js'
import Image from 'next/image'
import Link from 'next/link'
import { useMempool } from '@/lib/hooks/useMempool'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { useDispensersLatest, useDispensesLatest } from '@/lib/hooks/useDispensersLatest'
import { useMarkets } from '@/lib/hooks/useMarkets'
import { useDispenserMarkets } from '@/lib/hooks/useDispenserStats'
import { useBtcPrice, useLatestBlock, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useNow } from '@/lib/hooks/useNow'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { mempoolRows, type FeedRow } from '@/lib/live-feed'
import { formatAddress } from '@/utils/format-address'
import { marketPath } from '@/utils/pairs'
import { XCP_IMG_BASE } from '@/utils/constants'

type Tab = 'mempool' | 'latest' | 'xcp' | 'btc'

const ROWS = 10

/**
 * What is happening on the exchange, in four views.
 *
 * Mempool and Latest are one story told either side of a block: broadcast,
 * then settled. XCP and BTC are the two currencies things are priced in: XCP
 * markets trade on the book and in pools, BTC ones through dispensers.
 *
 * Opens on Mempool while anything is pending and on Latest when it is empty,
 * until the reader picks a tab themselves.
 */
export function LiveTable() {
  const { entries, isLoading } = useMempool()
  const pending = useMemo(() => mempoolRows(entries), [entries])
  const [picked, setPicked] = useState<Tab | null>(null)
  const tab = picked ?? (!isLoading && pending.length === 0 ? 'latest' : 'mempool')

  const tabs: { id: Tab; label: string; icon?: string; count?: number }[] = [
    { id: 'mempool', label: 'Mempool', count: entries.length },
    { id: 'latest', label: 'Latest' },
    { id: 'xcp', label: 'XCP', icon: 'XCP' },
    { id: 'btc', label: 'BTC', icon: 'BTC' },
  ]

  return (
    <section aria-label="Live activity">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <div role="tablist" className="flex items-center gap-5 sm:gap-7">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setPicked(t.id)}
              className={`flex h-11 items-center gap-2 text-lg font-semibold tracking-tight transition-colors sm:text-xl ${
                tab === t.id ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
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
        <BlockClock />
      </div>

      <div className="mt-2">
        {tab === 'mempool' && <MempoolStream limit={ROWS} />}
        {tab === 'latest' && <Latest />}
        {tab === 'xcp' && <XcpMarkets />}
        {tab === 'btc' && <BtcMarkets />}
      </div>
    </section>
  )
}

/** Pending transactions, running straight on into the trades that just settled. */
export function MempoolStream({ limit }: { limit: number }) {
  const { entries, isLoading, upstreamOk } = useMempool()
  const pending = useMemo(() => mempoolRows(entries), [entries])
  const room = limit - pending.length
  return (
    <>
      {!upstreamOk && <p className="px-2 py-3 text-amber-300">Could not reach the Counterparty node just now, so this list may be incomplete.</p>}
      {pending.length === 0 && !isLoading ? (
        <p className="px-2 py-5 text-zinc-500">Nothing waiting. Everything broadcast is in a block.</p>
      ) : (
        <Feed rows={pending.slice(0, limit)} loading={isLoading} empty="" />
      )}
      {room > 0 && !isLoading && (
        <>
          <h3 className="mt-5 px-2 pb-1 text-[15px] font-medium text-zinc-500">Just confirmed</h3>
          <Latest limit={room} />
        </>
      )}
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

function AssetArt({ asset, className, size }: { asset: string; className: string; size: number }) {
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

/** Trades and pending transactions, one row each. New arrivals slide in from the top. */
function Feed({ rows, loading, empty }: { rows: FeedRow[]; loading: boolean; empty: string }) {
  const now = useNow()
  const { formatAmount } = useDisplayPreferences()
  if (rows.length === 0) return loading ? <Skeleton /> : <Empty>{empty}</Empty>

  return (
    <ul>
      {rows.map((r) => (
        <li key={r.key} className="feed-row relative flex h-16 items-center gap-3 rounded-xl px-2 transition-colors hover:bg-zinc-900 sm:gap-4">
          <AssetArt asset={r.asset} className="size-10 rounded-lg" size={40} />
          <div className="min-w-0 flex-1 sm:flex-none sm:basis-56">
            <Link href={`/${encodeURIComponent(r.label)}`} className="block truncate font-medium text-zinc-100">
              <span aria-hidden className="absolute inset-0" />
              {r.label}
            </Link>
            <p className={`truncate text-sm ${TONE[r.tone]}`}>
              {r.verb}
              {r.count > 1 && <span className="text-zinc-500"> × {r.count}</span>}
            </p>
          </div>
          <span className="hidden flex-1 truncate text-right tabular-nums text-zinc-300 sm:block">
            {r.amount == null ? '' : formatAmount(r.amount)}
          </span>
          <div className="shrink-0 text-right tabular-nums sm:basis-40">
            <p className="text-zinc-100">{r.paid ? `${formatAmount(r.paid.amount)} ${r.paid.asset}` : <span className="sm:hidden">{r.amount == null ? '' : formatAmount(r.amount)}</span>}</p>
          </div>
          <span className="relative hidden shrink-0 basis-32 text-right font-mono text-xs text-zinc-500 lg:block">
            {formatAddress(r.source)}
          </span>
          <a
            href={`https://www.xcp.io/tx/${r.txHash}`}
            target="_blank"
            rel="noopener noreferrer"
            className="relative flex w-14 shrink-0 items-center justify-end gap-2 text-sm tabular-nums text-zinc-500 hover:text-zinc-200"
          >
            {r.pending && <LiveDot />}
            {age(r.timestamp, now)}
          </a>
        </li>
      ))}
    </ul>
  )
}

/** Settled trades from both venues, newest first. */
function Latest({ limit = 15 }: { limit?: number }) {
  const { orders, isLoading } = useLatestOrders('filled', { includeTotal: false })
  const { dispenses, isLoading: loadingDispenses } = useDispensesLatest({ includeTotal: false }, 30)
  const rows = useMemo<FeedRow[]>(() => {
    const trades = orders.map((o): FeedRow => {
      const buying = /^(buy|bid)$/i.test(o.side)
      return {
        key: o.tx_hash,
        verb: buying ? 'Buy' : 'Sell',
        tone: buying ? 'buy' : 'sell',
        asset: o.base_asset,
        label: o.base_asset_longname ?? o.base_asset,
        amount: o.amount,
        paid: { amount: o.price * o.amount, asset: o.quote_asset_longname ?? o.quote_asset },
        source: o.source,
        timestamp: o.block_time,
        txHash: o.tx_hash,
        count: 1,
        pending: false,
      }
    })
    const vends = dispenses.map((d): FeedRow => ({
      key: `${d.tx_hash}:${d.dispense_index}`,
      verb: 'Buy',
      tone: 'buy',
      asset: d.asset,
      label: d.asset_longname ?? d.asset,
      amount: d.dispense_quantity,
      paid: { amount: d.quote_volume, asset: 'BTC' },
      source: d.destination,
      timestamp: d.block_time,
      txHash: d.tx_hash,
      count: 1,
      pending: false,
    }))
    return [...trades, ...vends].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
  }, [orders, dispenses])
  return <Feed rows={rows.slice(0, limit)} loading={isLoading || loadingDispenses} empty="No trades to show right now." />
}

/** A market you can act on: what it costs, how it moved, how much traded, and the button. */
function MarketRow({ asset, label, price, usd, change, volume, href, action }: {
  asset: string
  label: string
  price: string
  usd: string | null
  /** Left out where the venue has no comparable history. */
  change?: number | null
  volume: string
  href: string
  action: string
}) {
  const { formatPct } = useMarketFormat()
  return (
    <li className="relative flex h-16 items-center gap-3 rounded-xl px-2 transition-colors hover:bg-zinc-900 sm:gap-4">
      <AssetArt asset={asset} className="size-10 rounded-lg" size={40} />
      <Link href={`/${encodeURIComponent(label)}`} className="min-w-0 flex-1 truncate font-medium text-zinc-100">
        <span aria-hidden className="absolute inset-0" />
        {label}
      </Link>
      <div className="shrink-0 text-right tabular-nums sm:basis-44">
        <p className="text-zinc-100">{price}</p>
        {usd && <p className="text-sm text-zinc-500">{usd}</p>}
      </div>
      {change !== undefined && (
        <span className={`hidden shrink-0 basis-20 text-right tabular-nums sm:block ${change == null ? 'text-zinc-600' : change >= 0 ? 'text-green-400' : 'text-red-400'}`}>
          {formatPct(change)}
        </span>
      )}
      <span className="hidden shrink-0 basis-32 text-right tabular-nums text-zinc-400 md:block">{volume}</span>
      <Link href={href} className="relative flex h-11 w-20 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-semibold text-zinc-100 transition-colors hover:bg-zinc-700">
        {action}
      </Link>
    </li>
  )
}

function useMarketFormat() {
  const { formatAmount, displayText } = useDisplayPreferences()
  return {
    /** Four significant digits: enough to compare prices, short enough to read. */
    short: (n: number) => (n > 0 && n < 1 ? displayText(new BigNumber(n).sd(4).toFixed()) : formatAmount(Number(n.toPrecision(4)))),
    formatPct: (n: number | null) => (n == null ? '–' : `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`),
  }
}

function XcpMarkets() {
  const { markets, isLoading } = useMarkets({ timeframe: '30d', quote: 'XCP', limit: ROWS })
  const { xcpUsd } = useXcpPrice()
  const { fiat } = useDisplayPreferences()
  const { short } = useMarketFormat()
  if (markets.length === 0) return isLoading ? <Skeleton /> : <Empty>No XCP trades this month.</Empty>
  return (
    <>
      <ul>
        {markets.map((m) => (
          <MarketRow
            key={m.pair}
            asset={m.base_asset}
            label={m.base_asset_longname ?? m.base_asset}
            price={m.last_price == null ? '–' : `${short(m.last_price)} XCP`}
            usd={m.last_price == null || xcpUsd == null || m.last_price * xcpUsd < 0.01 ? null : fiat(m.last_price * xcpUsd)}
            change={m.price_change}
            volume={m.volume == null ? '' : `${short(m.volume)} XCP`}
            href={marketPath(m.pair)}
            action="Trade"
          />
        ))}
      </ul>
      <More href="/explore/markets">All XCP markets</More>
    </>
  )
}

/** What bitcoin buys: the busiest dispensers of the month, then the newest ones opened. */
function BtcMarkets() {
  const { markets, isLoading } = useDispenserMarkets(ROWS)
  const { dispensers, isLoading: loadingNew } = useDispensersLatest({ status: 'open', includeTotal: false }, 40)
  const btcUsd = useBtcPrice()
  const { fiat } = useDisplayPreferences()
  const { short } = useMarketFormat()

  const rows = useMemo(() => {
    const busy = markets
      .filter((m) => m.active_dispensers > 0 && m.cheapest_price)
      .map((m) => ({
        asset: m.asset,
        label: m.asset_longname ?? m.asset,
        price: m.cheapest_price ?? 0,
        note: `${m.active_dispensers} ${m.active_dispensers === 1 ? 'seller' : 'sellers'}`,
      }))
    const seen = new Set(busy.map((m) => m.asset))
    const fresh = []
    for (const d of dispensers) {
      if (seen.has(d.asset)) continue
      seen.add(d.asset)
      fresh.push({ asset: d.asset, label: d.asset_longname ?? d.asset, price: d.price, note: 'Just listed' })
    }
    return [...busy, ...fresh].slice(0, ROWS)
  }, [markets, dispensers])

  if (rows.length === 0) return isLoading || loadingNew ? <Skeleton /> : <Empty>Nothing on sale for BTC right now.</Empty>
  return (
    <>
      <ul>
        {rows.map((m) => (
          <MarketRow
            key={m.asset}
            asset={m.asset}
            label={m.label}
            price={m.price >= 0.001 ? `${short(m.price)} BTC` : `${short(m.price * 1e8)} sats`}
            usd={btcUsd == null || m.price * btcUsd < 0.01 ? null : fiat(m.price * btcUsd)}
            volume={m.note}
            href={`/buy/${encodeURIComponent(m.label)}`}
            action="Buy"
          />
        ))}
      </ul>
      <More href="/explore/dispensers">Everything for sale in BTC</More>
    </>
  )
}

function More({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="mt-3 inline-flex h-11 items-center px-2 text-sm font-medium text-zinc-400 transition-colors hover:text-zinc-100">
      {children}
    </Link>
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
          <span className="size-10 rounded-lg bg-zinc-900" />
          <span className="h-4 w-40 rounded bg-zinc-900" />
          <span className="ml-auto h-4 w-24 rounded bg-zinc-900" />
        </li>
      ))}
    </ul>
  )
}
