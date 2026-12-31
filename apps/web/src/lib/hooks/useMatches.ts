import { useMemo } from 'react'
import useSWR from 'swr'
import { counterpartyUrl, fetcher } from '@/lib/api/client'

interface RawMatch {
  tx_hash?: string
  id?: string
  tx1_hash?: string
  tx1_address?: string
  source?: string
  status: string
  forward_asset: string
  backward_asset: string
  forward_quantity_normalized: string
  backward_quantity_normalized: string
  forward_asset_info?: { asset_longname: string | null }
  backward_asset_info?: { asset_longname: string | null }
  block_time: number
}

/** A trade that happened: the taker bought or sold `base` for `quote`, on the book or in a pool. */
export interface Match {
  key: string
  txHash: string
  side: 'buy' | 'sell'
  base: string
  baseLabel: string
  /** The money's readable name. */
  quote: string
  quoteAsset: string
  amount: number
  total: number
  taker: string | null
  time: number
}

/** Which side of a trade is the money. */
const rank = (asset: string) => (asset === 'BTC' ? 2 : asset === 'XCP' ? 1 : 0)

/**
 * Forward is what the taker received and backward what they paid, on the book
 * and in pools alike, so receiving the money side makes it a sale.
 */
function toMatch(m: RawMatch): Match {
  const sold = rank(m.forward_asset) > rank(m.backward_asset)
  const forward = { asset: m.forward_asset, label: m.forward_asset_info?.asset_longname, n: Number(m.forward_quantity_normalized) }
  const backward = { asset: m.backward_asset, label: m.backward_asset_info?.asset_longname, n: Number(m.backward_quantity_normalized) }
  const [base, quote] = sold ? [backward, forward] : [forward, backward]
  const txHash = m.tx1_hash ?? m.tx_hash ?? ''
  return {
    key: m.id ?? `${txHash}:${m.forward_asset}:${m.forward_quantity_normalized}`,
    txHash,
    side: sold ? 'sell' : 'buy',
    base: base.asset,
    baseLabel: base.label ?? base.asset,
    quote: quote.label ?? quote.asset,
    quoteAsset: quote.asset,
    amount: base.n,
    total: quote.n,
    taker: m.tx1_address ?? m.source ?? null,
    time: m.block_time,
  }
}

const OPTIONS = { refreshInterval: 60_000, dedupingInterval: 30_000 }

/**
 * The latest trades across every market, newest first, timed by when they
 * MATCHED. Filled orders are not a substitute: those carry the time the order
 * was placed, list both sides of one trade, and miss partial fills.
 */
export function useMatches(limit = 40) {
  const book = useSWR<{ result: RawMatch[] }>(counterpartyUrl(`/order_matches?status=completed&verbose=true&limit=${limit}`), fetcher, OPTIONS)
  const pools = useSWR<{ result: RawMatch[] }>(counterpartyUrl(`/pool_matches?verbose=true&limit=${limit}`), fetcher, OPTIONS)
  const matches = useMemo(
    () => [...(book.data?.result ?? []), ...(pools.data?.result ?? [])].map(toMatch).sort((a, b) => b.time - a.time).slice(0, limit),
    [book.data, pools.data, limit],
  )
  return { matches, isLoading: book.isLoading || pools.isLoading }
}
