import { describe, expect, it } from 'vitest'
import { sellWall } from '@/lib/sell-wall'
import type { Dispenser } from '@/types/trading'

const seller = (tx: string, btc: string, remaining: string) =>
  ({ tx_hash: tx, price_normalized: btc, give_remaining_normalized: remaining }) as Dispenser

describe('sellWall', () => {
  it('merges sellers at one price and orders levels cheapest first', () => {
    const wall = sellWall([seller('c', '0.00005660', '41'), seller('a', '0.00005650', '2000'), seller('b', '0.00005650', '1000')], 10)
    expect(wall.map((l) => [l.price, l.amount, l.sellers])).toEqual([[5650, 3000, 2], [5660, 41, 1]])
  })

  it('adds up what it costs to clear each level', () => {
    const wall = sellWall([seller('a', '0.0001', '100'), seller('b', '0.0002', '100')], 10)
    expect(wall.map((l) => l.clears)).toEqual([0.01, 0.03])
  })

  it('leaves out emptied dispensers', () => {
    expect(sellWall([seller('a', '0.0001', '0')], 10)).toEqual([])
  })
})
