import type { FeedRow } from '@/lib/live-feed'
import type { Sale } from '@/lib/sales'
import type { Fill } from '@/lib/tx-details'

const DAY = 86_400
const LENGTH = { sale: 0, day: DAY, week: 7 * DAY } as const
/** Blocks come about this far apart, which is all there is to go by for when an order was called off. */
const BLOCK = 600

export interface Standing {
  /** The last sale before it. */
  before: Sale | null
  /** How many of the other sales went for less; null when they are only known by the day. */
  rank: { below: number; of: number } | null
}

/** Where a price stands among an asset's sales, given what one unit came to in dollars at the time. */
export function standing(sales: Sale[], span: keyof typeof LENGTH, at: { time: number; usd: number; sold: boolean }): Standing {
  // A day's or a week's price includes this sale's own, so only the ones over by then come before it.
  const before = sales.findLast((s) => (span === 'sale' ? s.time < at.time : s.time + LENGTH[span] <= at.time)) ?? null
  if (span !== 'sale') return { before, rank: null }
  const self = at.sold ? sales.findIndex((s) => s.time === at.time && Math.abs(s.usd / at.usd - 1) < 1e-6) : -1
  const others = sales.filter((_, i) => i !== self)
  return { before, rank: others.length ? { below: others.filter((s) => s.usd < at.usd * (1 - 1e-6)).length, of: others.length } : null }
}

/** How much more or less than before, in words. */
export function against(value: number, base: number): string {
  if (!(value > 0) || !(base > 0)) return ''
  const times = value / base
  if (Math.abs(times - 1) < 0.005) return 'the same'
  if (times >= 3) return `${times >= 10 ? Math.round(times).toLocaleString('en-US') : times.toFixed(1).replace(/\.0$/, '')} times as much`
  return times > 1 ? `${Math.round((times - 1) * 100)}% more` : `${Math.max(1, Math.min(99, Math.round((1 - times) * 100)))}% less`
}

export interface Step { key: string; what: string; who?: string | null; amount?: number; time: number | null; /** Worked out rather than recorded. */ about?: boolean; done: boolean }

/** The order as the chain has it now. */
export interface ChainOrder { block_index: number; block_time: number; expire_index: number | null; status: string; expiration: number }

/** An offer's life: put up, taken bit by bit, and how it ended. */
export function lifeOf(row: FeedRow, fills: Fill[], order: ChainOrder | undefined, height: number | null, now: number): Step[] {
  const selling = row.tone === 'sell'
  const taken = [...fills].reverse().map((f): Step => ({
    key: f.key, what: row.kind === 'dispenser' ? 'Sold' : selling ? 'Sold' : 'Bought', who: f.who, amount: f.amount, time: f.time, done: true,
  }))
  const start: Step = { key: 'start', what: row.pending ? 'Sent' : row.kind === 'dispenser' ? 'Opened' : 'Placed', time: row.timestamp, done: true }
  const steps = [start, ...taken]
  if (row.pending) return [...steps, { key: 'end', what: 'Goes in the next block, most likely', time: null, done: false }]
  if (row.kind !== 'order' || !order) return steps
  if (row.state === 'Expired') return [...steps, { key: 'end', what: taken.length ? 'Ran out' : 'Ran out with no takers', time: order.block_time > (row.timestamp ?? 0) ? order.block_time : null, done: true }]
  if (row.state === 'Cancelled') {
    // Some have the block they run out at moved up to the one they were called off in. For the rest there is no telling when.
    const blocks = (order.expire_index ?? -1) - order.block_index
    const moved = blocks >= 0 && blocks < order.expiration - 1
    return [...steps, { key: 'end', what: 'Called off by its owner', time: row.timestamp && moved ? row.timestamp + blocks * BLOCK : null, about: true, done: true }]
  }
  if (row.offer && height && order.expire_index != null && order.expire_index > height) return [...steps, { key: 'end', what: 'Runs out', time: now + (order.expire_index - height) * BLOCK, about: true, done: false }]
  return steps
}
