import { describe, expect, it } from 'vitest'
import type { MarketEntry } from '@/lib/hooks/useMarkets'
import { quoteTabs } from '@/lib/quote-tabs'

const market = (base: string, quote: string, trades: number) =>
  ({ pair: `${base}_${quote}`, base_asset: base, quote_asset: quote, trade_count: trades }) as MarketEntry

describe('quoteTabs', () => {
  it('gives a busy currency its own tab and leaves the rest in Other', () => {
    const { hot, other } = quoteTabs([market('A', 'MEME', 8), market('B', 'MEME', 4), market('A', 'QUIET', 2)])
    expect(hot).toEqual(['MEME'])
    expect(other.map((m) => m.pair)).toEqual(['A_QUIET'])
  })

  it('never repeats the fixed currencies', () => {
    const { hot, other } = quoteTabs([market('A', 'XCP', 90), market('B', 'XCP', 90), market('A', 'PEPECASH', 90), market('B', 'PEPECASH', 9)])
    expect(hot).toEqual([])
    expect(other).toEqual([])
  })

  it('does not promote one busy market', () => {
    expect(quoteTabs([market('A', 'SOLO', 500)]).hot).toEqual([])
  })

  it('keeps the two busiest when more qualify', () => {
    const rows = ['ONE', 'TWO', 'THREE'].flatMap((q, i) => [market('A', q, 10 + i), market('B', q, 10)])
    expect(quoteTabs(rows).hot).toEqual(['THREE', 'TWO'])
  })
})
