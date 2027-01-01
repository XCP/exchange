import { describe, expect, it } from 'vitest'
import type { FeedRow } from '@/lib/live-feed'
import { depthAt } from '@/lib/market-depth'

const pool = { asset_reserve: 1_000_000, counter_reserve: 1000 }
const order = (tone: 'buy' | 'sell', each: number, over = {}) => ({ key: 'o', tone, pending: false, amount: 100, paid: { amount: each * 100, asset: 'XCP' }, ...over }) as FeedRow

describe('depthAt', () => {
  it('agrees with the pool about what that much would trade for', () => {
    const up = depthAt('CARD', pool, [], 0.25)
    expect((1_000_000 * up.xcp * 0.995) / (1000 + up.xcp * 0.995)).toBeCloseTo(up.amount, 4)
    const down = depthAt('CARD', pool, [], -0.25)
    expect((1000 * down.amount * 0.995) / (1_000_000 + down.amount * 0.995)).toBeCloseTo(down.xcp, 6)
  })
  it('trades nothing while the move is smaller than the fee', () => {
    expect(depthAt('CARD', pool, [], 0.004)).toMatchObject({ amount: 0, xcp: 0 })
    expect(depthAt('CARD', pool, [], -0.004)).toMatchObject({ amount: 0, xcp: 0 })
  })
  it('adds the orders passed on the way, and only those', () => {
    const base = depthAt('CARD', pool, [], 0.25)
    const all = [order('sell', 0.0011), order('sell', 0.0013), order('buy', 0.0009), order('sell', 0.0011, { pending: true }), order('sell', 0.0011, { paid: { amount: 0.11, asset: 'BTC' } })]
    const with_ = depthAt('CARD', pool, all, 0.25)
    expect(with_.amount - base.amount).toBeCloseTo(100, 6)
    expect(with_.xcp - base.xcp).toBeCloseTo(0.11, 9)
    expect(depthAt('CARD', pool, all, -0.25).amount - depthAt('CARD', pool, [], -0.25).amount).toBeCloseTo(100, 6)
  })
})
