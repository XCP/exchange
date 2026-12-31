import { describe, expect, it } from 'vitest'
import { expect as expected } from '@/lib/expected-match'
import type { FeedRow } from '@/lib/live-feed'

const order = (key: string, tone: 'buy' | 'sell', price: number, amount = 1, more: Partial<FeedRow> = {}): FeedRow => ({
  key, tone, amount, paid: { amount: price * amount, asset: 'XCP' }, verb: '', asset: 'CARD', label: 'CARD', source: null, timestamp: 0, txHash: key,
  pending: true, offer: true, trade: { kind: 'swap', give: 'XCP', giveLabel: 'XCP', get: 'CARD', getLabel: 'CARD' }, ...more,
})
const none = { orders: [], pool: null }
const will = (...args: Parameters<typeof expected>) => expected(...args)?.will

describe('expected match', () => {
  it('matches a resting order at its price or better, and lists otherwise', () => {
    const book = { orders: [{ tone: 'sell' as const, price: 50 }, { tone: 'buy' as const, price: 40 }], pool: null }
    expect(will(order('a', 'buy', 50), [], book)).toBe('match')
    expect(will(order('a', 'buy', 49), [], book)).toBe('list')
    expect(will(order('a', 'sell', 40), [], book)).toBe('match')
    expect(will(order('a', 'sell', 41), [], book)).toBe('list')
  })
  it('does not lose an exact price to rounding', () => {
    expect(will(order('a', 'buy', 100 / 3, 3), [], { orders: [{ tone: 'sell', price: (100 / 7) * 7 / 3 }], pool: null })).toBe('match')
  })
  it('counts the pool after its fee', () => {
    const pool = { asset_reserve: 1_000_000, counter_reserve: 1_000_000 }
    expect(will(order('a', 'buy', 1.002, 100), [], { orders: [], pool })).toBe('list')
    expect(will(order('a', 'buy', 1.01, 100), [], { orders: [], pool })).toBe('match')
    expect(will(order('a', 'sell', 0.998, 100), [], { orders: [], pool })).toBe('list')
    expect(will(order('a', 'sell', 0.99, 100), [], { orders: [], pool })).toBe('match')
  })
  it('sees two waiting orders that meet, but not itself or another asset', () => {
    const a = order('a', 'buy', 10), b = order('b', 'sell', 9)
    expect(will(a, [a, b], none)).toBe('match')
    expect(will(a, [a], none)).toBe('list')
    expect(will(a, [a, { ...b, asset: 'OTHER' }], none)).toBe('list')
  })
  it('says nothing about confirmed orders, dispensers or bitcoin pairs', () => {
    expect(expected(order('a', 'buy', 1, 1, { pending: false }), [], none)).toBeNull()
    expect(expected(order('a', 'sell', 1, 1, { trade: undefined }), [], none)).toBeNull()
    expect(expected(order('a', 'buy', 1, 1, { paid: { amount: 1, asset: 'BTC' } }), [], none)).toBeNull()
  })
})
