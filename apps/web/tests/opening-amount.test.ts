import { describe, expect, it } from 'vitest'
import { openingAmount } from '@/lib/opening-amount'

describe('openingAmount', () => {
  it('is one of anything worth having one of, or of no known price', () => {
    for (const usd of [48_000, 2.8, 0.28, 0.1, null, undefined, 0, NaN, Infinity]) expect(openingAmount(usd)).toBe('1')
  })
  it('is the first round number worth a dollar for the rest', () => {
    expect(openingAmount(0.05)).toBe('100')
    expect(openingAmount(0.0022)).toBe('1000')
    expect(openingAmount(0.001)).toBe('1000')
    expect(openingAmount(0.000017)).toBe('100000')
  })
  it('gives up where a price is only noise', () => {
    expect(openingAmount(1e-12)).toBe('1')
  })
})
