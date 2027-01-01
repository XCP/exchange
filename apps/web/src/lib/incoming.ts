import { usdEach, type UsdPer } from '@/lib/best-offers'
import { expect, isWaitingOrder, meetsPrice, type Resting } from '@/lib/expected-match'
import type { FeedRow } from '@/lib/live-feed'
import { isPool } from '@/lib/pool-offers'

/** What waiting trades are about to do to an offer standing on the chain. */
export interface Taking {
  /** Trades waiting to take from it. */
  count: number
  /** How much of it they want, where they say. */
  claimed: number | null
  /** Whether that is all of it. */
  all: boolean
  since: number | null
}

export interface Incoming {
  /** The offer on its way that beats what is there, or is the first there is. */
  ask: FeedRow | null
  bid: FeedRow | null
  takingAsk: Taking | null
  takingBid: Taking | null
  /** The offer now being taken, at whose price the next sale should be. */
  deal: { maker: FeedRow; since: number | null } | null
}

const each = (r: FeedRow) => (r.paid && r.amount ? r.paid.amount / r.amount : null)

/**
 * What the trades still waiting for a block mean for the best offers in one
 * asset: which are about to be taken, and which better ones are about to
 * arrive. Likely, not certain: nothing waiting is sure to be mined.
 */
export function incoming(asset: string, waiting: FeedRow[], book: { ask: FeedRow | null; bid: FeedRow | null; orders: FeedRow[]; pool: Resting['pool'] }, usdPer: UsdPer): Incoming {
  const mine = waiting.filter((r) => r.pending && r.asset === asset)
  const resting: Resting = {
    orders: book.orders.flatMap((r) => {
      const price = each(r)
      return r.tone !== 'plain' && r.paid?.asset === 'XCP' && price != null ? [{ tone: r.tone, price }] : []
    }),
    pool: book.pool,
  }

  const arriving = (tone: 'buy' | 'sell', best: FeedRow | null) => {
    const beats = (a: FeedRow, b: FeedRow) => {
      const [x, y] = [usdEach(a, usdPer), usdEach(b, usdPer)]
      return x != null && y != null && (tone === 'sell' ? x < y : x > y)
    }
    const listed = mine.filter((r) => r.tone === tone && r.take && expect(r, waiting, resting)?.will === 'list')
    const top = listed.reduce<FeedRow | null>((a, r) => (!a || beats(r, a) ? r : a), null)
    return top && (!best || beats(top, best)) ? { ...top, trade: top.take } : null
  }

  const taking = (best: FeedRow | null): Taking | null => {
    if (!best) return null
    const takers = best.kind === 'dispenser'
      // A payment sets off every dispenser its address runs, and only one of them is reported.
      ? waiting.filter((r) => r.kind === 'dispense' && (r.drains === best.txHash || (r.source != null && r.source === best.source)))
      : mine.filter((r) => isWaitingOrder(r) && r.tone !== best.tone && (isPool(best)
          ? expect(r, [], { orders: [], pool: book.pool })?.will === 'match'
          : r.paid?.asset === best.paid?.asset && meetsPrice(r, each(best))))
    if (takers.length === 0) return null
    // Something else out of the same address says nothing about how much of this one goes.
    const known = takers.every((r) => r.asset === asset && r.amount != null)
    const claimed = known ? takers.reduce((sum, r) => sum + (r.amount ?? 0), 0) : null
    return {
      count: takers.length, claimed, all: !isPool(best) && claimed != null && claimed >= (best.amount ?? 0),
      since: Math.min(...takers.map((r) => r.timestamp ?? Infinity)),
    }
  }

  const takingAsk = taking(book.ask)
  const takingBid = taking(book.bid)
  // A pool trades at a price of its own for every size, so its next one is not known.
  const deal = [{ maker: book.ask, by: takingAsk }, { maker: book.bid, by: takingBid }]
    .flatMap(({ maker, by }) => (maker && by && !isPool(maker) ? [{ maker, since: by.since }] : []))
    .sort((a, b) => (a.since ?? 0) - (b.since ?? 0))[0] ?? null
  return { ask: arriving('sell', book.ask), bid: arriving('buy', book.bid), takingAsk, takingBid, deal }
}
