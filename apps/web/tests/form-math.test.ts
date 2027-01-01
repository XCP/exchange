import { describe, expect, it } from 'vitest'
import { giveFor, poolGuess } from '@/lib/give-for'
import { lotsLeft, mostForSats } from '@/lib/dispenser-route'

const pool = (a: bigint, b: bigint, fee = 50n) => async (give: bigint) => {
  const g = give * (10_000n - fee)
  return { output: (g * b) / (a * 10_000n + g), unused: 0n }
}

describe('giveFor', () => {
  it('gets at least what was asked from a pool, and hardly more', async () => {
    const quote = pool(1_671_00000000n, 2_140_000_00000000n)
    const want = 12_000_00000000n
    const give = (await giveFor(want, poolGuess(want, 1_671_00000000n, 2_140_000_00000000n, 50)!, quote))!
    const { output } = await quote(give)
    expect(output >= want).toBe(true)
    expect((output - want) * 1000n < want).toBe(true)
  })
  it('gets there from a bad first guess', async () => {
    const quote = pool(1_671_00000000n, 2_140_000_00000000n)
    for (const guess of [1n, 1_671_00000000n * 5n]) {
      const give = (await giveFor(500_00000000n, guess, quote))!
      const { output } = await quote(give)
      expect(output >= 500_00000000n).toBe(true)
      expect(output < 505_00000000n).toBe(true)
    }
  })
  it('asks for the price of one whole card, not whatever the guess was', async () => {
    // One card at 175 XCP; the rest of what is given is handed back.
    const quote = async (give: bigint) => give >= 175_00000000n ? { output: 1n, unused: give - 175_00000000n } : { output: 0n, unused: give }
    expect(await giveFor(1n, 1_00000000n, quote)).toBe(175_00000000n)
  })
  it('says so when that much is not on offer', async () => {
    const quote = async (give: bigint) => ({ output: give > 100n ? 10n : give / 10n, unused: give > 100n ? give - 100n : 0n })
    expect(await giveFor(50n, 100n, quote)).toBeNull()
    expect(poolGuess(10n, 5n, 10n, 50)).toBeNull()
  })
})

describe('mostForSats', () => {
  const d = (tx_hash: string, satoshirate: number, left: number, lot = 1) => ({ tx_hash, satoshirate, give_quantity: lot, give_remaining: left, give_quantity_normalized: String(lot) }) as Parameters<typeof mostForSats>[0][number]
  it('takes the cheapest that holds it all', () => {
    expect(mostForSats([d('a', 100, 50), d('b', 110, 50)], 1000)).toEqual({ index: 0, lots: 10 })
  })
  it('goes past one that would run out', () => {
    expect(mostForSats([d('a', 100, 3), d('b', 110, 50)], 1000)).toEqual({ index: 1, lots: 9 })
  })
  it('never spends more than was given', () => {
    expect(mostForSats([d('a', 300, 50)], 1000)).toEqual({ index: 0, lots: 3 })
    expect(mostForSats([d('a', 300, 50)], 299)).toBeNull()
  })
  it('avoids one already being bought, unless it is the only one', () => {
    expect(mostForSats([d('a', 100, 50), d('b', 110, 50)], 1000, new Set(['a']))?.index).toBe(1)
    expect(mostForSats([d('a', 100, 50)], 1000, new Set(['a']))?.index).toBe(0)
  })
  it('compares sellers by what they hand over, not by lots', () => {
    expect(mostForSats([d('ten', 1000, 100, 10), d('one', 110, 50)], 1000)).toEqual({ index: 0, lots: 1 })
    expect(lotsLeft(d('x', 1, 150, 100))).toBe(1)
  })
})
