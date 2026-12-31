import type { MempoolEntry } from '@/lib/hooks/useMempool'

/**
 * One line in the live feed: what happened, to which asset, in words.
 *
 * `count` is above one when the same address did the same thing to the same
 * asset several times. A batch of twenty burns is one event to a reader, and
 * listing it twenty times pushes every trade off the screen.
 */
export interface FeedRow {
  key: string
  verb: string
  tone: 'buy' | 'sell' | 'plain'
  asset: string
  /** The asset's readable name, where a subasset has one. */
  label: string
  /** The asset's amount in display units, or null when unknown. */
  amount: number | null
  /** What was paid or asked for it. */
  paid: { amount: number; asset: string } | null
  source: string | null
  timestamp: number | null
  txHash: string
  count: number
  pending: boolean
  /** Where an order stands, in a word. */
  state?: string
  /** Where the row leads, when that is not the asset's own page. */
  href?: string
}

const VERB: Record<string, string> = {
  dispense: 'Buy',
  dispenser: 'Dispenser',
  send: 'Send',
  issuance: 'Issue',
  destruction: 'Burn',
  sweep: 'Sweep',
  match: 'Match',
}

/** Each trade is its own event; everything else folds when repeated. */
const TRADES = new Set(['order', 'match', 'dispense', 'dispenser'])

const MONEY = new Set(['XCP', 'BTC'])

function fromEntry(e: MempoolEntry): FeedRow {
  const base = {
    key: e.tx_hash,
    source: e.source,
    timestamp: e.timestamp,
    txHash: e.tx_hash,
    count: 1,
    pending: true,
  }
  if ((e.kind === 'order' || e.kind === 'match') && e.give_asset && e.get_asset) {
    // Giving money for an asset is a buy; anything else reads as a sale of what is given.
    const buying = MONEY.has(e.give_asset) && !(e.give_asset === 'XCP' && e.get_asset === 'BTC')
    const asset = buying ? e.get_asset : e.give_asset
    const paidAmount = buying ? e.give_quantity_normalized : e.get_quantity_normalized
    return {
      ...base,
      verb: buying ? 'Buy' : 'Sell',
      tone: buying ? 'buy' : 'sell',
      asset,
      label: asset,
      amount: buying ? e.get_quantity_normalized : e.give_quantity_normalized,
      paid: paidAmount == null ? null : { amount: paidAmount, asset: buying ? e.give_asset : e.get_asset },
    }
  }
  const asset = e.asset ?? e.give_asset ?? ''
  return {
    ...base,
    verb: VERB[e.kind] ?? 'Transaction',
    tone: e.kind === 'dispense' ? 'buy' : 'plain',
    asset,
    label: asset,
    amount: e.give_quantity_normalized,
    paid: e.kind === 'dispense' && e.btc_amount ? { amount: e.btc_amount / 1e8, asset: 'BTC' } : null,
  }
}

/** Pending transactions as feed rows: repeats folded together, newest first. */
export function mempoolRows(entries: MempoolEntry[]): FeedRow[] {
  const folded = new Map<string, FeedRow>()
  for (const entry of entries) {
    const row = fromEntry(entry)
    const trade = TRADES.has(entry.kind)
    const key = trade ? row.key : `${entry.kind}:${row.source}:${row.asset}`
    const seen = folded.get(key)
    if (!seen) {
      folded.set(key, { ...row, key })
      continue
    }
    seen.count += 1
    seen.amount = seen.amount == null || row.amount == null ? null : seen.amount + row.amount
    if ((row.timestamp ?? 0) > (seen.timestamp ?? 0)) seen.timestamp = row.timestamp
  }
  return [...folded.values()]
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
}
