import { describe, expect, it } from 'vitest'
import { bestOffers } from '@/lib/best-offers'
import { poolLadder, poolOffers } from '@/lib/pool-offers'

const each = (r: { amount: number | null; paid: { amount: number } | null }) => r.paid!.amount / r.amount!

describe('poolOffers', () => {
  const [ask, bid] = poolOffers('CARD', 'CARD', { asset_reserve: 1_000_000, counter_reserve: 1_000_000 }, true)
  it('charges the fee and the move in price both ways', () => {
    expect(each(ask)).toBeCloseTo(1 / 0.995 / (1 - 10 / 1_000_000), 8)
    expect(each(bid)).toBeLessThan(0.995)
    expect(each(bid)).toBeCloseTo(0.995, 4)
  })
  it('swaps in for buying and out for selling', () => {
    expect(ask.trade).toMatchObject({ kind: 'swap', give: 'XCP', get: 'CARD' })
    expect(bid.trade).toMatchObject({ kind: 'swap', give: 'CARD', get: 'XCP' })
  })
  it('prices whole units, and never the last one', () => {
    const rows = poolOffers('CARD', 'CARD', { asset_reserve: 1, counter_reserve: 500 }, false)
    expect(rows.map((r) => [r.tone, r.amount])).toEqual([['buy', 1]])
  })
  it('only wins when it is better after its fee', () => {
    const order = { ...ask, key: 'order', amount: 1, paid: { amount: 1.002, asset: 'XCP' } }
    expect(bestOffers([ask, order], { XCP: 3 }).ask?.key).toBe('order')
    expect(bestOffers([ask, { ...order, paid: { amount: 1.01, asset: 'XCP' } }], { XCP: 3 }).ask?.key).toBe(ask.key)
  })
  it('has nothing to offer when empty', () => {
    expect(poolOffers('CARD', 'CARD', { asset_reserve: 0, counter_reserve: 5 }, true)).toEqual([])
  })
})

describe('poolLadder', () => {
  const pool = { asset_reserve: 1_000_000, counter_reserve: 1000 }
  it('runs from dearest to cheapest, each rung worth its price or better', () => {
    const rows = poolLadder('CARD', 'CARD', pool, true, [])
    expect(rows.map((r) => r.tone)).toEqual(['sell', 'sell', 'buy', 'buy'])
    const prices = rows.map(each)
    expect([...prices].sort((a, b) => b - a)).toEqual(prices)
    // Buying both rungs through the pool's own arithmetic costs no more than they say.
    const [far, near] = rows
    const bought = far.amount! + near.amount!
    const cost = (1000 * bought) / ((1_000_000 - bought) * 0.995)
    expect(cost).toBeLessThan(far.paid!.amount + near.paid!.amount)
    // The rungs are drawn at trades of 10 and 50 XCP, so that is what taking them comes to.
    expect(cost).toBeCloseTo(50, 6)
    expect((1000 * near.amount!) / ((1_000_000 - near.amount!) * 0.995)).toBeCloseTo(10, 6)
  })
  it('spaces its rungs by how deep the pool is', () => {
    const span = (xcp: number) => { const r = poolLadder('CARD', 'CARD', { asset_reserve: 1_000_000, counter_reserve: xcp }, true, []); return each(r[0]) / each(r[1]) }
    expect(span(10_000)).toBeLessThan(span(1000))
  })
  it('ends a rung at an order within reach, and sorts before it', () => {
    const spot = 1000 / 1_000_000
    const order = { ...poolOffers('CARD', 'CARD', pool, true)[0], key: 'order', amount: 5, paid: { amount: 5 * spot * 1.05, asset: 'XCP' } }
    const rows = poolLadder('CARD', 'CARD', pool, true, [order])
    const rung = rows.find((r) => Math.abs(each(r) / each(order) - 1) < 1e-6)
    expect(rung?.tone).toBe('sell')
    expect(each(rung!)).toBeLessThan(each(order))
  })
  it('ignores orders far away or priced in something else', () => {
    const base = poolOffers('CARD', 'CARD', pool, true)[0]
    const far = { ...base, key: 'far', amount: 1, paid: { amount: 0.005, asset: 'XCP' } }
    const other = { ...base, key: 'other', amount: 1, paid: { amount: 0.00105, asset: 'BTC' } }
    expect(poolLadder('CARD', 'CARD', pool, true, [far, other])).toEqual(poolLadder('CARD', 'CARD', pool, true, []))
  })
  it('falls back to one unit when a whole one is out of reach', () => {
    const rows = poolLadder('CARD', 'CARD', { asset_reserve: 5, counter_reserve: 1000 }, false, [])
    expect(rows.map((r) => [r.tone, r.amount])).toEqual([['sell', 1], ['buy', 1]])
  })
})
