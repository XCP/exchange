import { describe, expect, it } from 'vitest'
import type { OhlcCandle } from '@/lib/hooks/useOhlc'
import { candlesInDollars, priceRange } from '@/lib/sales'

const DAY = 86_400
const start = Date.UTC(2026, 0, 1) / 1000
const days = Array.from({ length: 10 }, (_, i) => ({ day: new Date((start + i * DAY) * 1000).toISOString().slice(0, 10), xcp: 2 + i, btc: 1000 }))
const candle = (at: number, over: Partial<OhlcCandle> = {}): OhlcCandle => ({ t: start + at * DAY, o: 1, h: 1, l: 1, c: 0.5, v: 10, n: 2, ...over })

describe('candlesInDollars', () => {
  it('prices each day at its own rate and leaves out days without a sale', () => {
    const sales = candlesInDollars([{ quote: 'XCP', candles: [candle(1), candle(0), candle(2, { n: 0 })] }], 'day', days)
    expect(sales.map((s) => [s.usd, s.count])).toEqual([[1, 2], [1.5, 2]])
  })
  it('goes by the end of a week, or the newest rate while it is not over', () => {
    const [done, current] = candlesInDollars([{ quote: 'XCP', candles: [candle(0), candle(7)] }], 'week', days)
    expect(done.usd).toBe(4)
    expect(current.usd).toBe(5.5)
  })
  it('keeps each market apart but counts an overlapping week once', () => {
    const sales = candlesInDollars([{ quote: 'XCP', candles: [candle(0)] }, { quote: 'BTC', candles: [candle(0)] }, { quote: 'XCP', candles: [candle(0)] }], 'day', days)
    expect(sales.map((s) => s.quote)).toEqual(['XCP', 'BTC'])
  })
})

describe('priceRange', () => {
  const sales = (...usd: number[]) => usd.map((u, i) => ({ key: `${i}`, time: i, usd: u, price: u, quote: 'XCP', count: 1 }))
  it('leaves out a few sales far from the going rate', () => {
    expect(priceRange(sales(1, 1.1, 400, 1.2, 0.9, 0.001, 1, 1.1))).toEqual([0.9, 1.2])
  })
  it('keeps a real rise, a wide history and the latest', () => {
    expect(priceRange(sales(0.2, 0.3, 1, 1, 1.1, 1, 1.2, 1))).toEqual([0.2, 1.2])
    expect(priceRange(sales(0.001, 0.01, 0.1, 1, 10, 100))).toEqual([0.001, 100])
    expect(priceRange(sales(1, 1, 1, 1, 1, 1, 1, 50))).toEqual([1, 50])
  })
})
