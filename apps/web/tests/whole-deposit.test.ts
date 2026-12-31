import { describe, expect, it } from 'vitest'
import { wholeDeposit } from '@/lib/whole-deposit'

/** What Core mints for a deposit: messages/pooldeposit.py, compute_actual_deposit_amounts and the lines after it. */
const min = (a: bigint, b: bigint) => (a < b ? a : b)
function minted(a: bigint, b: bigint, ra: bigint, rb: bigint, supply: bigint) {
  const [x, y] = a * rb <= b * ra ? [a, (a * rb) / ra] : [(b * ra) / rb, b]
  return min((x * supply) / ra, (y * supply) / rb)
}

describe('wholeDeposit', () => {
  const [xcp, cards, supply] = [3_577_195_003n, 28n, 316_227n]

  it('is worth what it is quoted at, where the plain amount is not', () => {
    const typed = 2_550_000_000n
    const roundedUp = (typed * cards + xcp - 1n) / xcp
    expect(minted(typed, roundedUp, xcp, cards, supply) * 100n < ((typed * supply) / xcp) * 99n).toBe(true)
    const fit = wholeDeposit(typed, xcp, cards)!
    expect(fit.other).toBe(19n)
    expect(fit.give <= typed).toBe(true)
    expect((fit.give * supply) / xcp - minted(fit.give, fit.other, xcp, cards, supply) <= 1n).toBe(true)
  })

  it('leaves an amount that already fits alone', () => {
    const { give, other } = wholeDeposit(5_000_000_000n, xcp, cards)!
    expect(wholeDeposit(give, xcp, cards)).toEqual({ give, other })
  })

  it('is nothing when it does not reach one', () => {
    expect(wholeDeposit(100_000_000n, xcp, cards)).toBeNull()
  })
})
