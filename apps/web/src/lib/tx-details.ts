import type { FeedRow } from '@/lib/live-feed'

/** What the chain says about a transaction, as much of it as gets shown. */
export interface ChainTx {
  source: string
  destination: string | null
  btc_amount: number
  block_index: number
  block_time: number
  /** What the miner got, in sats. */
  fee: number
  events?: { event: string; params: Record<string, unknown> }[]
}

export interface ChainMatch {
  tx0_hash: string
  tx1_hash: string
  tx0_address: string
  tx1_address: string
  forward_asset: string
  forward_quantity_normalized: string
  backward_asset: string
  backward_quantity_normalized: string
  block_time: number
  status: string
}

export interface ChainDispense { tx_hash: string; destination: string; dispense_quantity_normalized: string; block_time: number }

/** One asset out of a payment that bought several. */
export interface Part { asset: string; label: string; amount: number }

/** One of the trades that filled an order, or one sale from a dispenser. */
export interface Fill { key: string; who: string | null; amount: number; time: number }

/** Everything one payment bought, adding up any asset that came from more than one dispenser. */
export function bundleOf(tx: ChainTx | undefined): Part[] {
  const parts = new Map<string, Part>()
  for (const { event, params } of tx?.events ?? []) {
    if (event !== 'DISPENSE') continue
    const asset = String(params.asset)
    const info = params.asset_info as { asset_longname?: string | null } | undefined
    const amount = Number(params.dispense_quantity_normalized) + (parts.get(asset)?.amount ?? 0)
    parts.set(asset, { asset, label: info?.asset_longname || asset, amount })
  }
  return [...parts.values()]
}

/** The match a row stands for: a match is filed under the older order, which can have several. */
export function matchOf(row: FeedRow, matches: ChainMatch[]): ChainMatch | undefined {
  const same = matches.filter((m) => m.block_time === row.timestamp && (!row.source || m.tx0_address === row.source || m.tx1_address === row.source))
  return same.length === 1 ? same[0] : undefined
}

/** The trades that filled an order, newest first, counted in the asset the order is about. */
export function fillsOf(row: FeedRow, matches: ChainMatch[], tx: ChainTx | undefined): Fill[] {
  const orders = matches.filter((m) => m.status === 'completed').map((m): Fill => ({
    key: `${m.tx0_hash}_${m.tx1_hash}`,
    who: m.tx0_hash === row.txHash ? m.tx1_address : m.tx0_address,
    amount: Number(m.forward_asset === row.asset ? m.forward_quantity_normalized : m.backward_quantity_normalized),
    time: m.block_time,
  }))
  const pool = (tx?.events ?? []).filter((e) => e.event === 'POOL_MATCH').map(({ params: p }, i): Fill => ({
    key: `pool:${i}`,
    who: null,
    amount: Number(p.forward_asset === row.asset ? p.forward_quantity_normalized : p.backward_quantity_normalized),
    time: Number(p.block_time),
  }))
  return [...orders, ...pool].sort((a, b) => b.time - a.time)
}

/** Whether a row can still be acted on, or only looked at. */
export const canTake = (row: FeedRow, expected?: 'match' | 'list'): boolean => row.offer && expected !== 'match'
