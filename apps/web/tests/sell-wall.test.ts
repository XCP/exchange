import { describe, expect, it } from 'vitest'
import { sellWall } from '@/lib/sell-wall'
import type { Dispenser } from '@/types/trading'

const seller = (tx: string, btc: string, remaining: string) =>
  ({ tx_hash: tx, price_normalized: btc, give_remaining_normalized: remaining }) as Dispenser

describe('sellWall', () => {
  it('merges sellers at one price and orders levels cheapest first', () => {
    const wall = sellWall([seller('c', '0.00005660', '41'), seller('a', '0.00005650', '2000'), seller('b', '0.00005650', '1000')])
    expect(wall.map((l) => [l.price, l.amount, l.txHashes])).toEqual([[0.0000565, 3000, ['a', 'b']], [0.0000566, 41, ['c']]])
  })

  it('adds up how much stands below each level and what it costs', () => {
    const wall = sellWall([seller('a', '0.0001', '100'), seller('b', '0.0002', '100')])
    expect(wall.map((l) => [l.upTo, l.clears])).toEqual([[100, 0.01], [200, 0.03]])
  })

  it('joins sellers less than a sat apart but charges what each one asks', () => {
    const wall = sellWall([seller('a', '0.00000008', '100'), seller('b', '0.000000084', '100')])
    expect(wall.map((l) => [l.price, l.amount])).toEqual([[0.00000008, 200]])
    expect(wall[0].clears).toBeCloseTo(0.0000164, 12)
  })

  it('stops at twice the cheapest price', () => {
    expect(sellWall([seller('a', '0.0001', '1'), seller('b', '0.0002', '1'), seller('c', '0.00020001', '1')])).toHaveLength(2)
  })

  it('leaves out emptied dispensers', () => {
    expect(sellWall([seller('a', '0.0001', '0')])).toEqual([])
  })
})
