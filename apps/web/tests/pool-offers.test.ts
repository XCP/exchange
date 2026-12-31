import { describe, expect, it } from 'vitest'
import { bestOffers } from '@/lib/best-offers'
import { poolOffers } from '@/lib/pool-offers'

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
