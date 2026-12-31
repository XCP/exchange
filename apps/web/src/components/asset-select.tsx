'use client'

import { useState } from 'react'
import Image from 'next/image'
import { Dialog } from '@/components/ui/dialog'
import { useSearch } from '@/lib/hooks/useSearch'
import { useMarkets } from '@/lib/hooks/useMarkets'
import { useAssets } from '@/lib/hooks/useAssets'
import { useDispenserMarkets } from '@/lib/hooks/useDispenserStats'
import { usePortfolioBalances } from '@/lib/hooks/usePortfolio'
import { useWallet } from '@/lib/wallet/wallet-context'
import { XCP_IMG_BASE } from '@/utils/constants'
import { formatAmount } from '@/utils/format-amount'

export type AssetSource = 'pairs' | 'dispensers' | 'holdings' | 'money'

/**
 * One line in the picker. Declared rather than inferred: the three sources
 * build rows from three different API shapes, and letting TypeScript union
 * those made `held` unreachable behind an `in` narrow.
 */
interface PickerRow {
  asset: string
  longname: string | null
  label: string
  /** Right-aligned context — the quote asset, or how many dispensers are open. */
  detail: string | null
  price: number | null
  /** Holdings only: what this wallet has, shown in place of a price. */
  held?: string
}

/**
 * The searchable asset picker. Controlled by the caller, because the thing
 * that opens it is the asset chip inside the form — not a trigger of its own.
 *
 * Search is the site's own /search, which ranks by real activity, so the
 * list is the assets worth trading rather than an alphabetical dump.
 */
function dedupeByAsset(rows: PickerRow[]): PickerRow[] {
  const seen = new Set<string>()
  return rows.filter((r) => (seen.has(r.asset) ? false : (seen.add(r.asset), true)))
}

export function AssetSelect({
  open,
  onOpenChange,
  onSelect,
  source = 'pairs',
  bitcoin = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Both names: the protocol one drives APIs, the longname drives URLs. */
  onSelect: (asset: string, longname: string | null) => void
  /**
   * Which population is being picked from:
   *  - `pairs`       assets with a DEX market
   *  - `dispensers`  assets someone is currently selling from a dispenser
   *  - `holdings`    anything at all, browsing your own balances first —
   *                  for opening a dispenser, where the point is to create
   *                  a market that doesn't exist yet
   *  - `money`       what to pay with or be paid in: bitcoin, XCP and the
   *                  few others things are priced in, then anything
   */
  source?: AssetSource
  /** Offers bitcoin as well, where the caller can turn that into a dispenser trade. */
  bitcoin?: boolean
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={source === 'money' ? 'Trade against' : 'Select asset'}
      description="Search assets by name"
      className="max-w-md"
    >
      <AssetSearch
        source={source}
        bitcoin={bitcoin}
        onPick={(asset, longname) => {
          onSelect(asset, longname)
          onOpenChange(false)
        }}
      />
    </Dialog>
  )
}

/** Split out so its search state unmounts with the dialog and resets per open. */
function AssetSearch({
  source,
  bitcoin,
  onPick,
}: {
  source: AssetSource
  bitcoin: boolean
  onPick: (asset: string, longname: string | null) => void
}) {
  const [query, setQuery] = useState('')
  const { address } = useWallet()
  const { data, isLoading } = useSearch(query)

  // With an empty box, offer something worth picking rather than an
  // instruction to type — but from the right population for the job.
  /**
   * All time, not 24h. Ranking the opening list by a day of volume meant
   * ranking it by zero — 95% of markets have not traded in a year — so "Most
   * active" was showing whatever the table happened to return first. The same
   * defect the search ranking had, and the same fix.
   */
  const { markets, isLoading: marketsLoading } = useMarkets({
    timeframe: 'all',
    limit: 12,
    quote: 'XCP',
  })
  const { markets: dispensed, isLoading: dispensedLoading } = useDispenserMarkets(12)
  const { balances, isLoading: balancesLoading } = usePortfolioBalances(
    source === 'holdings' ? address : null,
  )

  /**
   * The handful of assets everything else is priced in, pinned above the
   * list.
   *
   * Measured rather than hardcoded: ranking by how many markets use an asset
   * as their QUOTE is the empirical definition of "common here", and it
   * returns XCP (6,378 markets), PEPECASH (2,105), BITCRYSTALS (823),
   * DANKMEMECASH (575), BITCORN (306) — which is the list anyone who trades
   * on Counterparty would have written by hand, arrived at from the data. It
   * also stays right on its own as the network changes.
   *
   * "Most active" underneath answers a different question — what is moving
   * this month — and the two disagree constantly, which is why both are here.
   */
  const { assets: commonAssets } = useAssets({
    timeframe: 'all',
    sort: 'quote_markets',
    limit: 8,
    includeHidden: true,
  })
  const common = [
    ...(bitcoin && source !== 'money' ? [{ asset: 'BTC', asset_longname: null }] : []),
    ...commonAssets
    // Bitcoin trades through dispensers, so it is only ever the money side,
    // where it has a row of its own.
    .filter((a) => a.asset !== 'BTC' && (source !== 'money' || a.asset !== 'XCP'))
    .slice(0, 5),
  ]

  const browsing = query.length < 2

  const defaultRows: PickerRow[] =
    source === 'money'
      ? [
          { asset: 'BTC', longname: null, label: 'BTC', detail: 'Bitcoin', price: null },
          { asset: 'XCP', longname: null, label: 'XCP', detail: 'Counterparty', price: null },
          ...common.map((a) => ({ asset: a.asset, longname: a.asset_longname, label: a.asset_longname ?? a.asset, detail: null, price: null })),
        ]
      : source === 'dispensers'
      ? dispensed.map((d) => ({
          asset: d.asset,
          longname: d.asset_longname,
          label: d.asset_longname ?? d.asset,
          detail: d.active_dispensers > 0 ? `${d.active_dispensers} open` : null,
          price: d.cheapest_price ?? d.last_dispense_price,
        }))
      : source === 'holdings'
        ? balances.map((b) => ({
            asset: b.asset,
            longname: null,
            label: b.asset,
            detail: null,
            price: null,
            held: b.quantity_normalized,
          }))
        : markets.map((m) => ({
            asset: m.base_asset,
            longname: m.base_asset_longname,
            label: m.base_asset_longname ?? m.base_asset,
            detail: m.quote_asset,
            price: m.last_price,
          }))

  const bitcoinRow: PickerRow[] = bitcoin && source !== 'money' && ['btc', 'bitcoin'].some((n) => n.startsWith(query.trim().toLowerCase()))
    ? [{ asset: 'BTC', longname: null, label: 'BTC', detail: 'Bitcoin', price: null }]
    : []

  const searchRows: PickerRow[] =
    source === 'dispensers'
      ? (data?.dispensers ?? []).map((d) => ({
          asset: d.asset,
          longname: d.asset_longname,
          label: d.asset_longname ?? d.asset,
          detail: d.active_dispensers > 0 ? `${d.active_dispensers} open` : null,
          price: d.cheapest_price ?? d.last_dispense_price,
        }))
      : source === 'holdings'
        ? // Opening a dispenser MAKES the market, so the search is every
          // asset that exists rather than only ones already being traded.
          [...bitcoinRow, ...(data?.assets ?? []).map((a) => ({
            asset: a.asset,
            longname: a.asset_longname,
            label: a.asset_longname ?? a.asset,
            detail: null,
            price: null,
          }))]
        : [
            ...bitcoinRow,
            ...(source === 'money' ? defaultRows.filter((r) => r.label.toLowerCase().includes(query.trim().toLowerCase())) : []),
            ...(data?.pairs ?? []).map((p) => ({
              asset: p.base_asset,
              longname: p.base_asset_longname,
              label: p.base_asset_longname ?? p.base_asset,
              detail: p.quote_asset,
              price: p.last_price,
            })),
            // Many things only ever sold through dispensers, and the form can trade those too.
            ...(data?.assets ?? []).map((a) => ({ asset: a.asset, longname: a.asset_longname, label: a.asset_longname ?? a.asset, detail: null, price: null })),
          ]

  /**
   * One row per ASSET, not per market.
   *
   * The market search returns a row per pair, so PEPECASH came back four
   * times — once for each book it trades in — and the picker asks which
   * asset you want, not which book. The first occurrence wins, which is the
   * best-ranked one because the server already ordered them.
   */
  const rows = dedupeByAsset(browsing ? defaultRows : searchRows)
  const loading = browsing
    ? source === 'dispensers'
      ? dispensedLoading
      : source === 'holdings'
        ? balancesLoading
        : marketsLoading
    : isLoading

  return (
    <div>
      <div className="px-5 pb-3">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name" aria-label="Search by name"
          className="h-12 w-full rounded-2xl bg-zinc-800/70 px-4 text-base text-zinc-100 placeholder:text-zinc-500 focus:bg-zinc-800 focus:outline-none"
        />
      </div>
      {/* Only while browsing, and only for the market picker: the dispenser
          and holdings pickers draw from populations where these are not
          special. */}
      {browsing && (source === 'pairs' || bitcoin) && source !== 'money' && common.length > 0 && (
        <div className="px-5 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {common.map((a) => (
              <button
                key={a.asset}
                type="button"
                onClick={() => onPick(a.asset, a.asset_longname)}
                className="flex items-center gap-1.5 rounded-full bg-zinc-800 py-1.5 pl-2 pr-3 text-sm font-medium text-zinc-100 transition-colors hover:bg-zinc-700"
              >
                <PickerIcon asset={a.asset} label={a.asset_longname ?? a.asset} small />
                {a.asset_longname ?? a.asset}
              </button>
            ))}
          </div>
        </div>
      )}
      {browsing && rows.length > 0 && (
        <p className="px-5 pb-1 pt-1 text-sm text-zinc-400">
          {source === 'dispensers'
            ? 'Most dispensed'
            : source === 'holdings'
              ? 'Your balances'
              : source === 'money'
                ? 'Most used'
                : 'Most traded'}
        </p>
      )}
      <div className="max-h-[50vh] overflow-y-auto px-2 pb-3">
        {rows.map((row) => (
          <button
            key={`${row.asset}-${row.detail ?? ''}`}
            type="button"
            onClick={() => onPick(row.asset, row.longname)}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-zinc-800/70"
          >
            <PickerIcon asset={row.asset} label={row.label} />
            <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">{row.label}</span>
            {row.detail && <span className="text-sm text-zinc-400">{row.detail}</span>}
            {row.held != null ? (
              <span className="text-sm tabular-nums text-zinc-300">{formatAmount(row.held)}</span>
            ) : row.price != null ? (
              <span className="text-sm tabular-nums text-zinc-300">{formatAmount(row.price)}</span>
            ) : null}
          </button>
        ))}
        {!loading && rows.length === 0 && (
          <p className="px-3 py-10 text-center text-zinc-400">
            {!browsing
              ? 'No assets match that search'
              : source === 'dispensers'
                ? 'No open dispensers right now'
                : source === 'holdings'
                  ? 'Nothing in this wallet yet — search for any asset to open a dispenser.'
                  : 'No active markets right now'}
          </p>
        )}
        {loading && rows.length === 0 && (
          <p className="px-3 py-10 text-center text-zinc-400">
            {!browsing ? 'Searching…' : source === 'holdings' ? 'Loading balances…' : 'Loading markets…'}
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * The row's artwork, or a monogram when there is none. Plenty of assets have
 * no icon on the CDN, and the browser's torn-page glyph reads as a broken
 * page rather than as a token without a picture.
 */
function PickerIcon({ asset, label, small = false }: { asset: string; label: string; small?: boolean }) {
  const [broken, setBroken] = useState(false)
  const size = small ? 'size-5' : 'size-8'
  if (!asset || broken) {
    return (
      <span
        aria-hidden
        className={`flex ${size} shrink-0 items-center justify-center rounded-full bg-zinc-700 text-[9px] font-bold text-zinc-400`}
      >
        {label.slice(0, 2).toUpperCase()}
      </span>
    )
  }
  return (
    <Image
      src={`${XCP_IMG_BASE}/icon/${asset}`}
      alt=""
      width={small ? 20 : 32}
      height={small ? 20 : 32}
      className={`${size} shrink-0 rounded-full object-cover`}
      sizes={small ? '20px' : '32px'}
      unoptimized
      onError={() => setBroken(true)}
    />
  )
}
