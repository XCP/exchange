import type { MempoolEntry } from '@/lib/hooks/useMempool'

/**
 * One line in the live feed: what happened, to which asset, in words.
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
  pending: boolean
  /** Still there to be taken, as opposed to a trade that has happened. */
  offer: boolean
  /** Where it stands, in a word or two. */
  state?: string
  /** Where the row leads, when that is not the asset's own page. */
  href?: string
}

const MONEY = new Set(['XCP', 'BTC'])

function fromEntry(e: MempoolEntry): FeedRow {
  const base = {
    key: e.tx_hash,
    source: e.source,
    timestamp: e.timestamp,
    txHash: e.tx_hash,
    pending: true,
    offer: e.kind === 'order' || e.kind === 'dispenser',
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
  const buying = e.kind === 'dispense'
  const opening = e.event === 'OPEN_DISPENSER'
  return {
    ...base,
    verb: buying ? 'Buy' : opening ? 'Sell' : 'Update',
    tone: buying ? 'buy' : opening ? 'sell' : 'plain',
    asset,
    label: asset,
    amount: e.give_quantity_normalized,
    paid: buying && e.btc_amount ? { amount: e.btc_amount / 1e8, asset: 'BTC' } : null,
  }
}

/** Pending transactions as feed rows, newest first. */
export function mempoolRows(entries: MempoolEntry[]): FeedRow[] {
  return entries.map(fromEntry).sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
}
