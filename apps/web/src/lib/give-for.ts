/** What a quote says about giving a certain amount, in raw units. */
export interface Offered {
  /** What comes back for it. */
  output: bigint
  /** The part of it that was not needed or could not be used. */
  unused: bigint
}

/** No amount on the network is bigger, so needing more than this means there is not enough. */
const MOST = 9_223_372_036_854_775_807n

/** Close enough to the amount asked for: a hundredth of a percent over. */
const CLOSE = 10_000n

/**
 * The least to give to get at least `want`, or null when that much is not on
 * offer. The network only answers the opposite question, what a given amount
 * brings, so this asks it a few times, each guess corrected by the last answer.
 * Never settles for less than was asked.
 */
export async function giveFor(want: bigint, guess: bigint, quote: (give: bigint) => Promise<Offered>, tries = 8): Promise<bigint | null> {
  let give = guess > 0n ? guess : 1n
  let short = 0n
  let enough: bigint | null = null
  for (let i = 0; i < tries; i++) {
    const { output, unused } = await quote(give)
    const used = give - unused
    if (output >= want) {
      const needed = used > 0n ? used : give
      if (enough === null || needed < enough) enough = needed
      if ((output - want) * CLOSE <= want) return enough
    } else {
      if (give > short) short = give
      // Everything on offer was taken and it still was not enough.
      if (unused > 0n && output > 0n && unused * 100n > give) return enough
    }
    // Same rate as this answer, rounded up; halfway between the bounds when that falls outside them.
    let next: bigint = output > 0n && used > 0n ? (used * want + output - 1n) / output : give * 100n
    if (next <= short) next = enough === null ? short + short / 1000n + 1n : (short + enough) / 2n
    if (enough !== null && next >= enough) next = (short + enough) / 2n
    if (next === give || next <= short || next > MOST) break
    give = next
  }
  return enough
}

/** A first guess from what a pool holds: the constant product rule, fee included. */
export function poolGuess(want: bigint, reserveIn: bigint, reserveOut: bigint, feeBps: number): bigint | null {
  if (want >= reserveOut || reserveIn <= 0n) return null
  const beforeFee = (reserveIn * want) / (reserveOut - want) + 1n
  return (beforeFee * 10_000n) / BigInt(10_000 - feeBps) + 1n
}
