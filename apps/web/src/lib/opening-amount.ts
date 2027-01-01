/** Below this, one of something is too little to tell anyone anything. */
const WORTH_ONE = 0.1

/**
 * How many a form opens on: one, or for something worth next to nothing the
 * first round number worth at least a dollar.
 */
export function openingAmount(usdEach: number | null | undefined): string {
  if (usdEach == null || !(usdEach > 0) || !Number.isFinite(usdEach) || usdEach >= WORTH_ONE) return '1'
  // The nudge keeps a hair of floating point from costing a whole power of ten.
  const zeros = Math.ceil(-Math.log10(usdEach) - 1e-9)
  // Past here a price is noise, and so is any amount worked out from it.
  return zeros > 9 ? '1' : `1${'0'.repeat(zeros)}`
}
