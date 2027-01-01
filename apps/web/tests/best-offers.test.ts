import { describe, expect, it } from 'vitest'
import { bestOffers } from '@/lib/best-offers'
import type { FeedRow } from '@/lib/live-feed'
import { salesInDollars } from '@/lib/sales'

const USD = { XCP: 3, BTC: 50_000 }
const row = (key: string, tone: 'buy' | 'sell', amount: number, total: number, asset: string, more: Partial<FeedRow> = {}): FeedRow => ({
  key, tone, amount, paid: { amount: total, asset }, verb: '', asset: 'CARD', label: 'CARD', source: null, timestamp: 0, txHash: key, pending: false, offer: true, trade: { kind: 'buy', asset: 'CARD', label: 'CARD' }, ...more,
})

describe('bestOffers', () => {
  it('compares XCP orders with BTC dispensers in dollars, per unit', () => {
    const rows = [row('dispenser', 'sell', 1, 0.005, 'BTC'), row('order', 'sell', 2, 140, 'XCP'), row('low', 'buy', 1, 5, 'XCP'), row('high', 'buy', 4, 40, 'XCP')]
    const { ask, bid } = bestOffers(rows, USD)
    expect(ask?.key).toBe('order')
    expect(bid?.key).toBe('high')
  })
  it('prefers an offer with a dollar price, and falls back to one without', () => {
    const odd = row('odd', 'sell', 1, 1, 'PEPECASH')
    expect(bestOffers([odd, row('xcp', 'sell', 1, 900, 'XCP')], USD).ask?.key).toBe('xcp')
    expect(bestOffers([odd], USD).ask?.key).toBe('odd')
  })
  it('ignores offers that cannot be taken here, however good they look', () => {
    const boast = row('boast', 'buy', 1, 3333, 'BTC', { trade: undefined })
    expect(bestOffers([boast, row('real', 'buy', 1, 5, 'XCP')], USD).bid?.key).toBe('real')
    expect(bestOffers([boast], USD).bid).toBeNull()
  })
  it('ignores trades that happened and offers still waiting for a block', () => {
    expect(bestOffers([row('done', 'sell', 1, 1, 'XCP', { offer: false }), row('soon', 'sell', 1, 1, 'XCP', { pending: true })], USD).ask).toBeNull()
  })
})

describe('salesInDollars', () => {
  const trade = { kind: 'order' as const, block_index: 1, tx_hash: 'a', side: 'buy' as const, amount: 1, counterparty: null }
  const days = [{ day: '2020-01-01', xcp: 2, btc: 7000 }, { day: '2024-01-01', xcp: 9, btc: 42_000 }]
  it("uses each day's own rate and puts the oldest first", () => {
    const sales = salesInDollars([
      { ...trade, id: 2, block_time: Date.UTC(2024, 0, 1, 5) / 1000, price: 0.01, quote_asset: 'BTC' },
      { ...trade, id: 1, block_time: Date.UTC(2020, 0, 1, 5) / 1000, price: 10, quote_asset: 'XCP' },
    ], days)
    expect(sales.map((s) => s.usd)).toEqual([20, 420])
  })
  it('leaves out other currencies and days without a rate', () => {
    expect(salesInDollars([
      { ...trade, id: 1, block_time: Date.UTC(2020, 0, 1) / 1000, price: 10, quote_asset: 'PEPECASH' },
      { ...trade, id: 2, block_time: Date.UTC(2021, 0, 1) / 1000, price: 10, quote_asset: 'XCP' },
    ], days)).toEqual([])
  })
})
