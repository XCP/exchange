'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { useDisplayPreferences } from '@/lib/display-preferences'
import type { PoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { usePool } from '@/lib/hooks/usePools'
import { useUsdPer } from '@/components/home/use-pick'
import type { FeedRow } from '@/lib/live-feed'
import { repeatTrade } from '@/lib/trade-plan'
import { poolFeeLabel } from '@/utils/pool-fee'

/** Trades through a pool, and what people have put in and taken out, newest first. */
export function usePoolRows(asset: string, venue: Pick<PoolVenue, 'lp_asset' | 'counter_asset'>): { rows: FeedRow[]; isLoading: boolean } {
  const { matches, deposits, withdrawals, isLoading } = usePool(venue.lp_asset, 100)
  const other = venue.counter_asset
  const rows = useMemo(() => {
    const base = (t: { tx_hash: string; block_time: number; source: string }, kind: string) => ({
      key: `${kind}:${t.tx_hash}`, txHash: t.tx_hash, timestamp: t.block_time, source: t.source, pending: false, offer: false, asset, label: asset,
    })
    const moved = (t: { asset_a: string; quantity_a: number; quantity_b: number }) => (t.asset_a === asset ? t.quantity_a : t.quantity_b)
    return [
      ...matches.map((m): FeedRow => {
        // Forward is what the pool paid out, so getting the asset forward is buying it.
        const sold = m.forward_asset !== asset
        const [amount, total] = sold ? [m.backward_quantity, m.forward_quantity] : [m.forward_quantity, m.backward_quantity]
        return {
          ...base(m, 'match'), kind: 'match', verb: sold ? 'Sell' : 'Buy', tone: sold ? 'sell' : 'buy', state: 'Completed', amount, paid: { amount: total, asset: other },
          trade: repeatTrade({ side: sold ? 'sell' : 'buy', asset, quote: other }),
        }
      }),
      ...deposits.map((d): FeedRow => ({ ...base(d, 'deposit'), verb: 'Add', tone: 'plain', state: 'Added', amount: moved(d), paid: null })),
      ...withdrawals.map((w): FeedRow => ({ ...base(w, 'withdrawal'), verb: 'Remove', tone: 'plain', state: 'Removed', amount: moved(w), paid: null })),
    ].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
  }, [matches, deposits, withdrawals, asset, other])
  return { rows, isLoading }
}

/** What the pool holds, what it charges, and what that has earned the people who fill it. */
export function PoolFacts({ asset, venue }: { asset: string; venue: PoolVenue }) {
  const { pool } = usePool(venue.lp_asset, 100)
  const { quantity, money } = useDisplayPreferences()
  const usdPer = useUsdPer()
  const other = venue.counter_asset
  const rate = usdPer[other]
  const each = venue.counter_reserve / venue.asset_reserve
  const inOther = (a: number, b: number) => (pool?.asset_a === asset ? a * each + b : b * each + a)
  const worth = (amount: number) => (rate == null ? `${quantity(amount)} ${other}` : money(amount * rate))
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-2xl bg-zinc-800/50 px-4 py-4 tabular-nums">
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        <div>
          <dt className="text-sm text-zinc-400">In the pool, {worth(venue.counter_reserve * 2)}</dt>
          <dd className="text-lg font-semibold text-zinc-50">{quantity(venue.asset_reserve)} {asset} <span className="font-normal text-zinc-500">and</span> {quantity(venue.counter_reserve)} {other}</dd>
        </div>
        <div>
          <dt className="text-sm text-zinc-400">Fee per trade</dt>
          <dd className="text-lg font-semibold text-zinc-50">{poolFeeLabel(asset, other)}</dd>
        </div>
        <div>
          <dt className="text-sm text-zinc-400">Earned, 30 days</dt>
          <dd className="text-lg font-semibold text-zinc-50">{pool && worth(inOther(pool.fees_30d_a ?? 0, pool.fees_30d_b ?? 0))}</dd>
        </div>
      </dl>
      <Link href={`/liquidity/deposit/${encodeURIComponent(asset)}/${encodeURIComponent(other)}`} className="flex h-11 items-center rounded-full bg-zinc-700 px-5 font-semibold text-zinc-50 transition-colors hover:bg-zinc-600">Add liquidity</Link>
    </div>
  )
}
