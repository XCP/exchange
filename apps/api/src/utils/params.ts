const BITCOIN_ADDRESS_RE =
  /^(?:[13][a-km-zA-HJ-NP-Z1-9]{25,34}|bc1[ac-hj-np-z02-9]{11,71})$/;

export function parseLimit(
  raw: string | null,
  fallback: number,
  max: number
): number {
  const parsed = parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

export function parseOffset(raw: string | null): number {
  const parsed = parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

export function isValidBitcoinAddress(address: string): boolean {
  return BITCOIN_ADDRESS_RE.test(address);
}
