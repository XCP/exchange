'use client'

import { useMemo, useState } from 'react'
import BigNumber from 'bignumber.js'
import Image from 'next/image'
import Link from 'next/link'
import { useMempool } from '@/lib/hooks/useMempool'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { useDispensersLatest, useDispensesLatest } from '@/lib/hooks/useDispensersLatest'
import { useMarkets, type MarketEntry } from '@/lib/hooks/useMarkets'
import { useDispenserMarkets } from '@/lib/hooks/useDispenserStats'
import { useBtcPrice, useLatestBlock, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useNow } from '@/lib/hooks/useNow'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { quoteTabs } from '@/lib/quote-tabs'
import { mempoolRows, type FeedRow } from '@/lib/live-feed'
import { marketPath } from '@/utils/pairs'
import { XCP_IMG_BASE } from '@/utils/constants'

const ROWS = 10
const TAPE_ROWS = 14

/** The month's markets in every currency. One request, shared by every tab that reads it. */
function useMonth() {
  return useMarkets({ timeframe: '30d', limit: 500 })
}

/**
 * What is happening on the exchange.
 *
 * Mempool is the tape: broadcast at the top, running down into what has just
 * settled. The rest are markets, by the currency they are priced in: XCP, BTC
 * and PEPECASH always, then any currency busy enough this month to earn a tab
 * (lib/quote-tabs), then Other.
 */
export function LiveTable() {
  const { count } = useMempool()
  const { markets } = useMonth()
  const { hot, other } = useMemo(() => quoteTabs(markets), [markets])
  const [picked, setPicked] = useState('mempool')

  const tabs: { id: string; label: string; icon?: string; count?: number }[] = [
    { id: 'mempool', label: 'Mempool', count },
    ...['XCP', 'BTC', 'PEPECASH', ...hot].map((asset) => ({ id: asset, label: asset, icon: asset })),
    ...(other.length > 0 ? [{ id: 'other', label: 'Other' }] : []),
  ]
  // A currency can cool off, and lose its tab, while someone is reading it.
  const tab = tabs.some((t) => t.id === picked) ? picked : 'mempool'

  return (
    <section aria-label="Live activity">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <div role="tablist" className="-mx-4 flex min-w-0 max-w-[100vw] items-center gap-5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:max-w-full sm:gap-7 sm:px-0">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={(e) => {
                setPicked(t.id)
                e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' })
              }}
              className={`flex h-11 shrink-0 items-center gap-2 text-lg font-semibold tracking-tight transition-colors sm:text-xl ${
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
        {tab === 'mempool' && <MempoolStream limit={TAPE_ROWS} />}
        {tab === 'BTC' && <BtcMarkets />}
        {tab === 'other' && <OtherMarkets markets={other} />}
        {tab !== 'mempool' && tab !== 'BTC' && tab !== 'other' && <QuoteMarkets key={tab} quote={tab} />}
      </div>
    </section>
  )
}

/** Pending transactions, running straight on into the trades that just settled. */
export function MempoolStream({ limit }: { limit: number }) {
  const { entries, isLoading, upstreamOk } = useMempool()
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

const HEAD = 'hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 sm:flex'

/**
 * The tape. Read left to right it answers, in order: buy or sell, what, at
 * what price, how much, for how much in total, and when. New lines slide in.
 */
function Feed({ rows, loading, empty }: { rows: FeedRow[]; loading: boolean; empty: string }) {
  const now = useNow()
  const { formatAmount } = useDisplayPreferences()
  const { short } = useMarketFormat()
  if (rows.length === 0) return loading ? <Skeleton /> : <Empty>{empty}</Empty>

  return (
    <>
      <div aria-hidden className={HEAD}>
        <span className="w-16">Type</span>
        <span className="flex-1">Asset</span>
        <span className="w-36 text-right">Price</span>
        <span className="hidden w-28 text-right md:block">Amount</span>
        <span className="w-32 text-right">Total</span>
        <span className="w-28 text-right">Status</span>
      </div>
      <ul>
        {rows.map((r) => {
          const price = r.paid && r.amount ? r.paid.amount / r.amount : null
          return (
            <li key={r.key} className="feed-row relative flex h-15 items-center gap-3 rounded-xl px-2 tabular-nums transition-colors hover:bg-zinc-900 sm:gap-4">
              <span className={`hidden w-16 shrink-0 font-semibold sm:block ${TONE[r.tone]}`}>{r.verb}</span>
              <AssetArt asset={r.asset} className="size-9 rounded-lg" size={36} />
              <div className="min-w-0 flex-1">
                <Link href={`/${encodeURIComponent(r.label)}`} className="block truncate font-medium text-zinc-100">
                  <span aria-hidden className="absolute inset-0" />
                  {r.label}
                  {r.count > 1 && <span className="font-normal text-zinc-500"> × {r.count}</span>}
                </Link>
                <span className={`block text-sm font-medium sm:hidden ${TONE[r.tone]}`}>{r.verb}</span>
              </div>
              <span className="hidden w-36 shrink-0 text-right text-zinc-100 sm:block">
                {price != null && r.paid && (r.paid.asset === 'BTC' ? `${short(price * 1e8)} sats` : <>{short(price)} <Unit>{r.paid.asset}</Unit></>)}
              </span>
              <span className="hidden w-28 shrink-0 text-right text-zinc-300 md:block">{r.amount == null ? '' : formatAmount(r.amount)}</span>
              <span className="shrink-0 text-right text-zinc-100 sm:w-32">
                {r.paid
                  ? <>{short(r.paid.amount)} <Unit>{r.paid.asset}</Unit></>
                  : <span className="text-zinc-300 sm:hidden">{r.amount == null ? '' : formatAmount(r.amount)}</span>}
              </span>
              <a
                href={`https://www.xcp.io/tx/${r.txHash}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`relative flex h-11 w-12 shrink-0 items-center justify-end gap-2 text-sm hover:text-zinc-100 sm:w-28 ${r.pending ? 'text-amber-400' : 'text-zinc-500'}`}
              >
                {r.pending && <><LiveDot /><span className="hidden sm:inline">Pending</span></>}
                {age(r.timestamp, now)}
              </a>
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** A currency's name beside its number, quiet enough that the numbers line up as a column. */
function Unit({ children }: { children: string }) {
  return <span className="text-zinc-500">{children.length > 8 ? `${children.slice(0, 7)}…` : children}</span>
}

/** Settled trades from both venues, newest first. */
function useSettled() {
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
  return { rows, loading: isLoading || loadingDispenses }
}

function MarketHead({ name, change, last }: { name: string; change?: boolean; last: string }) {
  return (
    <div aria-hidden className={HEAD}>
      <span className="flex-1">{name}</span>
      <span className="w-40 text-right">Price</span>
      {change && <span className="w-24 text-right">30 days</span>}
      {change && <span className="hidden w-32 text-right md:block">Volume</span>}
      <span className="hidden w-24 text-right lg:block">{last}</span>
      <span className="w-20" />
    </div>
  )
}

/** A market you can act on: what it costs, which way it is going, how busy it is, and the button. */
function MarketRow({ asset, label, pairedWith, price, unit, usd, change, volume, last, href, action }: {
  asset: string
  label: string
  /** The other half of the pair. Left out for a dispenser, which is a shop, not a market. */
  pairedWith?: string
  price: string
  unit: string
  usd?: string | null
  /** Left out, with volume, where the venue has no comparable history. */
  change?: number | null
  volume?: string
  last: string
  href: string
  action: string
}) {
  return (
    <li className="relative flex h-16 items-center gap-3 rounded-xl px-2 tabular-nums transition-colors hover:bg-zinc-900 sm:gap-4">
      <AssetArt asset={asset} className="size-10 rounded-lg" size={40} />
      <Link href={`/${encodeURIComponent(label)}`} className="min-w-0 flex-1 font-medium text-zinc-100">
        <span aria-hidden className="absolute inset-0" />
        <span className="block truncate sm:inline">{label}</span>
        {pairedWith && <span className="block truncate text-sm font-normal text-zinc-500 sm:inline sm:text-base"> / {pairedWith}</span>}
      </Link>
      <div className="shrink-0 text-right sm:w-40">
        <p className="text-zinc-100">{price} {unit.length <= 6 && <span className="text-zinc-500">{unit}</span>}</p>
        {usd && <p className="hidden text-sm text-zinc-500 sm:block">{usd}</p>}
        {change !== undefined && <p className="text-sm sm:hidden"><Change value={change} /></p>}
      </div>
      {change !== undefined && <span className="hidden w-24 shrink-0 text-right sm:block"><Change value={change} /></span>}
      {volume !== undefined && <span className="hidden w-32 shrink-0 text-right text-zinc-300 md:block">{volume}</span>}
      <span className="hidden w-24 shrink-0 text-right text-sm text-zinc-500 lg:block">{last}</span>
      <Link href={href} className="relative flex h-11 w-20 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-semibold text-zinc-100 transition-colors hover:bg-zinc-700">
        {action}
      </Link>
    </li>
  )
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

function useMarketFormat() {
  const { formatAmount, displayText } = useDisplayPreferences()
  return {
    /** Four significant digits: enough to compare prices, short enough to read. */
    short: (n: number) => (n > 0 && n < 1 ? displayText(new BigNumber(n).sd(4).toFixed()) : formatAmount(Number(n.toPrecision(4)))),
  }
}

/** What is priced in one currency, busiest first. */
function QuoteMarkets({ quote }: { quote: string }) {
  const { markets, isLoading } = useMonth()
  const rows = markets.filter((m) => m.quote_asset === quote)
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
    .slice(0, ROWS)
  return <Markets markets={rows} loading={isLoading} empty={`Nothing has traded for ${quote} this month.`} />
}

/** Everything else. Volumes here are in different currencies, so the latest trade leads instead. */
function OtherMarkets({ markets }: { markets: MarketEntry[] }) {
  const rows = [...markets].sort((a, b) => (b.last_trade_time ?? 0) - (a.last_trade_time ?? 0)).slice(0, ROWS)
  return <Markets markets={rows} loading={false} empty="" />
}

function Markets({ markets, loading, empty }: { markets: MarketEntry[]; loading: boolean; empty: string }) {
  const now = useNow()
  const { xcpUsd } = useXcpPrice()
  const { fiat } = useDisplayPreferences()
  const { short } = useMarketFormat()
  if (markets.length === 0) return loading ? <Skeleton /> : <Empty>{empty}</Empty>
  return (
    <>
      <MarketHead name="Pair" change last="Last trade" />
      <ul>
        {markets.map((m) => {
          const quote = m.quote_asset_longname ?? m.quote_asset
          const usd = m.quote_asset === 'XCP' && m.last_price != null && xcpUsd != null ? m.last_price * xcpUsd : null
          return (
            <MarketRow
              key={m.pair}
              asset={m.base_asset}
              label={m.base_asset_longname ?? m.base_asset}
              price={m.last_price == null ? '–' : short(m.last_price)}
              pairedWith={quote}
              unit={quote}
              usd={usd == null || usd < 0.01 ? null : fiat(usd)}
              change={m.price_change}
              volume={m.volume == null ? '' : short(m.volume)}
              last={now && m.last_trade_time ? `${age(m.last_trade_time, now)} ago` : ''}
              href={marketPath(m.pair)}
              action="Trade"
            />
          )
        })}
      </ul>
      <More href="/explore/markets">All markets</More>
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
      <MarketHead name="Buy with BTC" last="For sale" />
      <ul>
        {rows.map((m) => (
          <MarketRow
            key={m.asset}
            asset={m.asset}
            label={m.label}
            price={m.price >= 0.001 ? short(m.price) : short(m.price * 1e8)}
            unit={m.price >= 0.001 ? 'BTC' : 'sats'}
            usd={btcUsd == null || m.price * btcUsd < 0.01 ? null : fiat(m.price * btcUsd)}
            last={m.note}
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
