import { describe, expect, it } from 'vitest'
import { sellNow } from '@/lib/sell-now'

const pool = { asset_reserve: 1000, counter_reserve: 100 }
const out = (q: number) => (100 * q * 0.995) / (1000 + q * 0.995)

describe('what a holding would fetch now', () => {
  it('counts only what buyers want, best first', () => {
    expect(sellNow('CARD', 1_000_000, [{ price: 2, amount: 3 }, { price: 5, amount: 1 }], null, true)).toBe(11)
    expect(sellNow('CARD', 2, [{ price: 2, amount: 3 }, { price: 5, amount: 1 }], null, true)).toBe(7)
    expect(sellNow('CARD', 10, [], null, true)).toBe(0)
  })

  it('goes through a pool at what it really pays, not its price times the lot', () => {
    expect(sellNow('COIN', 500, [], pool, false)).toBeCloseTo(out(500), 10)
    expect(sellNow('COIN', 1e9, [], pool, false)).toBeLessThan(100)
  })

  it('never does worse than either the offers or the pool alone, and splits for the best', () => {
    const bids = [{ price: 0.08, amount: 200 }]
    const both = sellNow('COIN', 400, bids, pool, false)
    expect(both).toBeGreaterThan(200 * 0.08 + out(200) - 1e-9)
    expect(both).toBeGreaterThan(out(400))
  })

  it('does not split a whole thing between two buyers', () => {
    expect(sellNow('CARD', 1, [{ price: 0.0994, amount: 1 }], pool, true)).toBeCloseTo(0.0994, 10)
  })
})
