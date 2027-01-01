import { computePoolInputForTargetPrice, computePoolOutput } from '@xcp/wallet-sdk'
import { poolGuess } from '@/lib/give-for'

export interface PoolSide { reserveIn: bigint; reserveOut: bigint; feeBps: number }

/**
 * How much of a swap waits instead of filling, and the slippage that would fill
 * it all. A quote is for the average price, but Core trades with a pool only
 * until the NEXT unit would cost more than the order allows, so a swap that
 * moves the price further than its slippage stops part of the way.
 */
export function poolReach(pool: PoolSide, swap: { give: bigint; out: bigint; poolOut: bigint; min: bigint }): { waits: bigint; needs: number } {
  const { give, out, poolOut, min } = swap
  if (poolOut <= 0n || out <= 0n || min <= 0n) return { waits: 0n, needs: 0 }
  const least = poolGuess(poolOut, pool.reserveIn, pool.reserveOut, pool.feeBps) ?? give
  const wanted = least < give ? least : give
  const reached = computePoolInputForTargetPrice(pool.reserveIn, pool.reserveOut, give, min, pool.feeBps, give)
  // The very last units round against the taker, which is dust and not worth a word.
  const waits = reached >= wanted || computePoolOutput(pool.reserveIn, pool.reserveOut, reached, pool.feeBps) * 1000n >= poolOut * 999n ? 0n : wanted - reached
  if (waits === 0n) return { waits, needs: 0 }
  const last = (Number(pool.reserveOut - poolOut) / Number(pool.reserveIn + wanted)) * (1 - pool.feeBps / 10_000)
  const average = Number(out) / Number(give)
  return { waits, needs: Math.ceil((1 - last / average) * 1000 + 1) / 10 }
}
