/**
 * The deposit nearest under `give` whose other half comes out whole. Core takes
 * only what the pool's ratio covers with the other side rounded down, and mints
 * for that, so anything over it is refused or given to the pool for nothing.
 * Null when it does not reach a single one.
 */
export function wholeDeposit(give: bigint, reserveGive: bigint, reserveOther: bigint): { give: bigint; other: bigint } | null {
  if (reserveGive <= 0n || reserveOther <= 0n) return null
  const other = (give * reserveOther) / reserveGive
  return other > 0n ? { give: (other * reserveGive + reserveOther - 1n) / reserveOther, other } : null
}
