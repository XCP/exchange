import type { ChainTx } from '@/lib/tx-details'

/** What someone just sent, in the words it will be read back in. */
export interface Trade {
  kind: 'buy' | 'sell' | 'deposit' | 'withdraw'
  /** An order can rest, a payment to a dispenser cannot, and opening a dispenser only puts something up. */
  through: 'order' | 'dispenser' | 'listing' | 'pool'
  asset: string
  label: string
  amount: number | null
  /** What it is traded for: the whole of it, or for each one when putting something up. */
  money: { amount: number; label: string; each?: boolean } | null
}

export interface SentTx extends ChainTx { confirmed: boolean; valid: boolean | null }

/** An order as the chain has it. What is left can go below zero, when it got more than it asked for. */
export interface SentOrder {
  status: string
  give_quantity_normalized: string
  give_remaining_normalized: string
  get_quantity_normalized: string
  get_remaining_normalized: string
}

export interface Outcome {
  state: 'waiting' | 'done' | 'part' | 'open' | 'failed'
  /** What really changed hands, once that is known. */
  amount?: number
  paid?: number
  /** Whether what is left of a part-done order can still trade. */
  resting?: boolean
}

/**
 * How a sent transaction turned out. Bitcoin confirming it is not enough:
 * a payment to a dispenser that has just sold out confirms and buys nothing.
 */
export function outcomeOf(trade: Trade, tx: SentTx | null | undefined, order: SentOrder | null | undefined): Outcome {
  if (!tx?.confirmed || tx.valid == null) return { state: 'waiting' }
  if (!tx.valid) return { state: 'failed' }
  if (trade.through === 'pool') return { state: 'done' }
  if (trade.through === 'listing') return { state: 'open' }
  if (trade.through === 'dispenser') {
    const got = (tx.events ?? []).filter((e) => e.event === 'DISPENSE' && e.params.asset === trade.asset)
    if (got.length === 0) return { state: 'failed' }
    return { state: 'done', amount: got.reduce((sum, e) => sum + Number(e.params.dispense_quantity_normalized), 0), paid: tx.btc_amount / 1e8 }
  }
  if (!order) return { state: 'waiting' }
  const gave = Number(order.give_quantity_normalized) - Number(order.give_remaining_normalized)
  const got = Number(order.get_quantity_normalized) - Number(order.get_remaining_normalized)
  const [amount, paid] = trade.kind === 'buy' ? [got, gave] : [gave, got]
  if (order.status === 'filled') return { state: 'done', amount, paid }
  // A swap that ran out of offers can end with some of it done and the rest given back.
  if (gave > 0 && got > 0) return { state: 'part', amount, paid, resting: order.status === 'open' }
  return { state: order.status === 'open' ? 'open' : 'failed' }
}
