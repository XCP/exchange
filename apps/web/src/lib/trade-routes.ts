
/**
 * Pretty deep links for the form surfaces, without minting a page per pair.
 *
 * `/swap`, `/swap/XCP`, `/swap/XCP/PEPECASH` are all the SAME page with the
 * form pre-filled differently — there is no unique content on the deeper
 * ones, only a different default. Two assets over a few thousand tradeable
 * ones is a combinatorial number of URLs, so left alone a crawler would
 * happily discover an unbounded set of near-identical pages and dilute the
 * one that matters.
 *
 * So every parameterized variant declares the bare route as its canonical.
 * That is the tool built for "same page, different parameters": it keeps the
 * link shareable and crawlable while consolidating all ranking signals onto
 * one URL.
 *
 * Deliberately NOT paired with `noindex`. Google's own guidance is that the
 * two are contradictory — a canonical says "index the other one", noindex
 * says "index nothing" — and when a crawler picks the canonical it can carry
 * the noindex across the cluster and drop the base page too. Canonical alone
 * achieves what we want here.
 */

/** The asset shapes routes accept — plain names, and dotted subasset longnames. */
const ASSET_PATTERN = /^[A-Za-z0-9._@!-]{1,64}$/

/**
 * Clean a URL segment into something worth looking up.
 *
 * Case is the subtlety. A plain Counterparty asset name is always uppercase
 * A-Z, so upcasing it is safe and makes /swap/pepecash work. A SUBASSET
 * longname is not: `SOUNDGARDEN.Black_Hole_Sun` is a real mainnet asset, and
 * upcasing it produces a name that is merely resolvable — the API is
 * forgiving on lookup — while being wrong to display or link. So anything
 * containing a dot keeps the case it arrived with, and the exact spelling is
 * settled by resolveAsset against the chain.
 */
export function normalizeAsset(segment: string | undefined): string | null {
  if (!segment) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(segment)
  } catch {
    return null
  }
  const cleaned = decoded.includes('.') ? decoded : decoded.toUpperCase()
  return ASSET_PATTERN.test(cleaned) ? cleaned : null
}

/**
 * A give/get pair from the URL. One segment names the asset of interest and
 * leaves the direction at its default; two name both legs explicitly, so
 * `/swap/XCP/PEPECASH` and `/swap/PEPECASH/XCP` are opposite directions of
 * the same market.
 */
export interface PairRoute {
  first: string | null
  second: string | null
}

export function parsePairSegments(segments: string[] | undefined): PairRoute {
  const [a, b] = segments ?? []
  return { first: normalizeAsset(a), second: normalizeAsset(b) }
}

/**
 * Point the address bar at a pair without re-running the route.
 *
 * `router.replace()` looks right for this and is wrong: changing a dynamic
 * segment re-renders it and REMOUNTS the client component, wiping every
 * piece of local state the form holds. Verified by typing an amount and
 * flipping — the amount was gone, and so was the flip button's rotation.
 *
 * Nothing on these pages needs the server when a leg changes. The params
 * seed the form on first load and after that the client owns the truth, so
 * the URL is a bookmark being kept in step rather than a data source. The
 * native History API is what updates a bookmark; Next.js supports it for
 * exactly this case.
 *
 * The trade-off is that `generateMetadata` doesn't re-run, so the tab title
 * keeps whatever the pair was on load. A stale title costs less than losing
 * what someone typed, and a shared or reloaded URL still renders correctly
 * because the params are still authoritative on entry.
 */
export function replacePairPath(path: string) {
  if (typeof window !== 'undefined') window.history.replaceState(null, '', path)
}
