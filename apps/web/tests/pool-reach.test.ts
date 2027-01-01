import { computePoolOutput } from '@xcp/wallet-sdk'
import { describe, expect, it } from 'vitest'
import { poolReach } from '@/lib/pool-reach'
import { slippageMinimum } from '@/utils/numeric'

const swap = (pool: { reserveIn: bigint; reserveOut: bigint; feeBps: number }, give: bigint, slippage: number) => {
  const out = computePoolOutput(pool.reserveIn, pool.reserveOut, give, pool.feeBps)
  return poolReach(pool, { give, out, poolOut: out, min: BigInt(slippageMinimum(Number(out), slippage)) })
}

describe('poolReach', () => {
  // Seen on a real test chain: 3 sold into 20 / 50 XCP with 5% slippage traded 2 and left 1 as an order.
  const cards = { reserveIn: 20n, reserveOut: 5_000_000_000n, feeBps: 50 }

  it('says what a big swap leaves waiting, as Core does', () => {
    expect(swap(cards, 3n, 5).waits).toBe(1n)
  })

  it('names a slippage that fills all of it', () => {
    for (const [pool, give] of [[cards, 3n], [cards, 9n], [{ reserveIn: 10n ** 13n, reserveOut: 10n ** 11n, feeBps: 50 }, 10n ** 12n]] as const) {
      const { waits, needs } = swap(pool, give, 5)
      expect(waits > 0n).toBe(true)
      expect(swap(pool, give, needs).waits).toBe(0n)
      expect(swap(pool, give, needs - 1).waits > 0n).toBe(true)
    }
  })

  it('stays quiet when the slippage covers the move, or no pool is involved', () => {
    expect(swap({ reserveIn: 10n ** 13n, reserveOut: 10n ** 11n, feeBps: 50 }, 10n ** 11n, 1.5).waits).toBe(0n)
    expect(poolReach(cards, { give: 3n, out: 600n, poolOut: 0n, min: 570n }).waits).toBe(0n)
  })
})
