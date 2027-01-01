import type { MempoolEntry } from '@/lib/hooks/useMempool'
import { repeatTrade, takeOrder, type TradePlan } from '@/lib/trade-plan'

/**
 * One line in the live feed: what happened, to which asset, in words.
 */
export interface FeedRow {
  key: string
  /** What sort of thing it is; missing on a pool, which is no transaction at all. */
  kind?: MempoolEntry['kind']
  verb: string
  tone: 'buy' | 'sell' | 'plain'
  asset: string
  /** The asset's readable name, where a subasset has one. */
  label: string
  /** The asset's amount in display units, or null when unknown. */
  amount: number | null
  /** What was paid or asked for it. */
  paid: { amount: number; asset: string } | null
  /** How many assets one payment bought, when that leaves this one without a price of its own. */
  bundle?: number
  source: string | null
  timestamp: number | null
  txHash: string
  pending: boolean
  /** Still there to be taken, as opposed to a trade that has happened. */
  offer: boolean
  /** Where it stands, in a word or two. */
  state?: string
  /** For a payment, the dispenser it empties. */
  drains?: string
  /** For an order waiting for a block, the other side of it, for when nobody else looks set to take it first. */
  take?: TradePlan
  /** Where the row leads, when that is not the asset's own page. */
  href?: string
  /** What picking the row sets the form up to do, when there is something to do. */
  trade?: TradePlan
}

const MONEY = new Set(['XCP', 'BTC'])

function fromEntry(e: MempoolEntry): FeedRow {
  const base = {
    key: e.tx_hash,
    kind: e.kind,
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
    const amount = buying ? e.get_quantity_normalized : e.give_quantity_normalized
    const side = buying ? 'buy' : 'sell'
    const quote = buying ? e.give_asset : e.get_asset
    return {
      ...base,
      verb: buying ? 'Buy' : 'Sell',
      tone: buying ? 'buy' : 'sell',
      asset,
      label: asset,
      amount,
      paid: paidAmount == null ? null : { amount: paidAmount, asset: quote },
      // Not the other side of it by default: many orders still waiting are about to fill
      // against one already on the book, and would be gone before an answer to them arrived.
      trade: repeatTrade({ side, asset, quote }),
      take: e.kind === 'order' && amount != null && paidAmount != null ? takeOrder({ side, asset, quote, amount, total: paidAmount }) : undefined,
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
    // A dispenser still waiting for its block cannot be paid yet, so it gets no trade.
    trade: buying ? { kind: 'buy', asset, label: asset } : undefined,
    drains: buying ? e.dispenser_tx_hash ?? undefined : undefined,
    paid: buying && e.btc_amount ? { amount: e.btc_amount / 1e8, asset: 'BTC' } : null,
  }
}

/** Pending transactions as feed rows, newest first. Orders paid in bitcoin are left out, as they are from the open ones. */
export function mempoolRows(entries: MempoolEntry[]): FeedRow[] {
  return entries.filter((e) => e.kind !== 'order' || (e.give_asset !== 'BTC' && e.get_asset !== 'BTC')).map(fromEntry).sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
}
