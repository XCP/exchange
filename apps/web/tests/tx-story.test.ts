import { describe, expect, it } from 'vitest'
import type { FeedRow } from '@/lib/live-feed'
import type { Sale } from '@/lib/sales'
import { against, lifeOf, standing, type ChainOrder } from '@/lib/tx-story'

const DAY = 86_400
const sale = (time: number, usd: number): Sale => ({ key: `${time}:${usd}`, time, usd, price: usd, quote: 'XCP', count: 1 })

describe('standing', () => {
  const sales = [sale(10, 5), sale(20, 50), sale(30, 20), sale(40, 8)]
  it('finds the sale before and ranks a sale among the others, not itself', () => {
    expect(standing(sales, 'sale', { time: 30, usd: 20, sold: true })).toEqual({ before: sales[1], rank: { below: 2, of: 3 } })
  })
  it('puts an asking price next to every sale', () => {
    expect(standing(sales, 'sale', { time: 99, usd: 60, sold: false })).toEqual({ before: sales[3], rank: { below: 4, of: 4 } })
    expect(standing([], 'sale', { time: 99, usd: 60, sold: false })).toEqual({ before: null, rank: null })
  })
  it('does not take a day that includes this sale for the one before it', () => {
    const days = [sale(0, 1), sale(DAY, 2)]
    expect(standing(days, 'day', { time: DAY + 5, usd: 2, sold: true })).toEqual({ before: days[0], rank: null })
  })
})

describe('against', () => {
  it('says how prices compare', () => {
    expect([against(50, 100), against(130, 100), against(400, 100), against(2500, 100), against(100.1, 100), against(0.1, 100), against(1, 0)])
      .toEqual(['50% less', '30% more', '4 times as much', '25 times as much', 'the same', '99% less', ''])
  })
})

describe('lifeOf', () => {
  const row = (over: Partial<FeedRow>) => ({ kind: 'order', tone: 'sell', timestamp: 1000, pending: false, offer: false, state: 'Filled', ...over }) as FeedRow
  const order = (over: Partial<ChainOrder> = {}): ChainOrder => ({ block_index: 100, block_time: 1000, expire_index: 200, status: '', expiration: 100, ...over })
  it('lists takers oldest first between the start and the end', () => {
    const fills = [{ key: 'b', who: null, amount: 2, time: 3000 }, { key: 'a', who: 'x', amount: 1, time: 2000 }]
    expect(lifeOf(row({ state: 'Expired' }), fills, order({ block_time: 9000 }), 500, 0).map((s) => [s.what, s.time])).toEqual([['Placed', 1000], ['Sold', 2000], ['Sold', 3000], ['Ran out', 9000]])
  })
  it('works out when one was called off, and when an open one runs out', () => {
    expect(lifeOf(row({ state: 'Cancelled' }), [], order({ expire_index: 106 }), 500, 0).at(-1)).toMatchObject({ time: 4600, about: true })
    expect(lifeOf(row({ state: 'Cancelled' }), [], order(), 500, 0).at(-1)).toMatchObject({ time: null })
    expect(lifeOf(row({ state: 'Open', offer: true }), [], order(), 190, 50_000).at(-1)).toMatchObject({ what: 'Runs out', time: 56_000, done: false })
  })
  it('says a waiting one is still on its way', () => {
    expect(lifeOf(row({ pending: true, offer: true }), [], undefined, 1, 0).map((s) => s.done)).toEqual([true, false])
  })
})
