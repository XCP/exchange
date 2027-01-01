import { describe, expect, it } from 'vitest'
import type { FeedRow } from '@/lib/live-feed'
import { orderBook } from '@/lib/order-book'

const row = (key: string, price: number, asset = 'XCP'): FeedRow => ({
  key, tone: 'sell', amount: 2, paid: { amount: price * 2, asset }, verb: '', asset: 'CARD', label: 'CARD', source: null, timestamp: 0, txHash: key, pending: false, offer: true,
})
const keys = (rows: FeedRow[]) => rows.map((r) => r.key)

describe('orderBook', () => {
  it('orders by price per unit and splits at the pool', () => {
    const { above, below, others } = orderBook([row('low', 1), row('high', 9), row('btc', 0.1, 'BTC'), row('near', 6), row('at', 5)], 5, 20)
    expect(keys(above)).toEqual(['high', 'near'])
    expect(keys(below)).toEqual(['at', 'low'])
    expect(keys(others)).toEqual(['btc'])
  })
  it('keeps what is nearest the pool when there are too many', () => {
    const rows = [1, 2, 3, 4, 6, 7, 8, 9].map((p) => row(String(p), p))
    const { above, below } = orderBook(rows, 5, 4)
    expect(keys(above)).toEqual(['7', '6'])
    expect(keys(below)).toEqual(['4', '3'])
  })
  it('gives one side the room the other does not need', () => {
    const { above, below } = orderBook([1, 6, 7, 8, 9].map((p) => row(String(p), p)), 5, 4)
    expect(keys(above)).toEqual(['8', '7', '6'])
    expect(keys(below)).toEqual(['1'])
  })
})
