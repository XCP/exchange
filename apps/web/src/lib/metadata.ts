import type { Metadata } from 'next'

const DEFAULT_DESCRIPTION = 'Buy and sell XCP, Rare Pepes and every other Counterparty token on Bitcoin, through orders, dispensers and pools.'

/** What a page without a picture of its own is shared with. */
const SHARE_IMAGE = '/og.png'

function formatPrice(price: number | null | undefined): string {
  if (price == null) return ''
  if (price >= 1) return price.toLocaleString('en-US', { maximumFractionDigits: 4 })
  // Small numbers: show significant digits
  return price.toLocaleString('en-US', { maximumSignificantDigits: 4, maximumFractionDigits: 8, roundingPriority: 'lessPrecision' })
}

/** A name as a tab or a card has room for it. Subassets run to 250 letters. */
export function shortName(name: string): string {
  return name.length > 60 ? `${name.slice(0, 59)}…` : name
}

function ogFields(
  title: string,
  description: string,
  path?: string,
  /** Pages under /[asset] draw their own, which Next adds by itself. */
  ownImage = false,
): Pick<Metadata, 'openGraph' | 'twitter' | 'alternates'> {
  return {
    /**
     * `path` was feeding og:url and nothing else, so the site emitted no
     * canonical at all. Every caller already passes the page's one true path,
     * which is exactly what a canonical is — /liquidity/deposit and
     * /liquidity/withdrawal are the case that made the omission visible, but
     * it applied everywhere.
     *
     * Relative on purpose: metadataBase in app/layout resolves it, so the
     * host lives in one place instead of in every call site.
     */
    ...(path ? { alternates: { canonical: path } } : {}),
    // A page's own fields replace the site's rather than adding to them, so these are said again.
    openGraph: {
      siteName: 'XCP DEX',
      type: 'website',
      locale: 'en_US',
      title,
      description,
      ...(path ? { url: path } : {}),
      ...(ownImage ? {} : { images: [{ url: SHARE_IMAGE, width: 1200, height: 630 }] }),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(ownImage ? {} : { images: [SHARE_IMAGE] }),
    },
  }
}

/** The least anyone is asking for one, of what orders want in XCP and dispensers in BTC. */
export interface Floor { amount: number; unit: 'XCP' | 'BTC'; usd: number | null }

export function floorOf(ask: number | null | undefined, dispenser: number | null | undefined, prices: { xcp: number | null; btc: number | null } | null): Floor | null {
  const offer = (amount: number | null | undefined, unit: Floor['unit'], rate: number | null | undefined): Floor[] =>
    amount != null && amount > 0 ? [{ amount, unit, usd: rate ? amount * rate : null }] : []
  const [inXcp] = offer(ask, 'XCP', prices?.xcp)
  const [inBtc] = offer(dispenser, 'BTC', prices?.btc)
  // Without a price in dollars the two cannot be compared, and the order stands.
  if (inXcp && inBtc) return inXcp.usd != null && inBtc.usd != null && inBtc.usd < inXcp.usd ? inBtc : inXcp
  return inXcp ?? inBtc ?? null
}

/** An amount of money as a card has room for it. */
export function floorText({ amount, unit }: Floor): string {
  return `${formatPrice(amount)} ${unit}`
}

export function floorUsd({ usd }: Floor): string | null {
  return usd == null ? null : `$${usd.toLocaleString('en-US', usd >= 1000 ? { maximumFractionDigits: 0 } : usd >= 0.01 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 2 })}`
}

/**
 * An asset page.
 *
 * The description is a fact line: what one costs now, or last went for, and
 * how many there are. These links are shared far more than they are searched,
 * and a card has one job, which is to say what this is.
 *
 * The asset's own on-chain description is left out. It is often a URL, a JSON
 * blob or the issuer's advertising, and none of those survive being pasted
 * into a chat window.
 */
export function buildAssetMetadata(
  asset: string,
  { floor, last, supply }: { floor?: Floor | null; /** Last price in XCP. */ last?: number | null; supply?: string | null } = {},
): Metadata {
  // The number belongs in the title: it is what a tab, a search result and a share all show first.
  const name = shortName(asset)
  const title = floor ? `${name} · ${floorText(floor)}` : name
  const usd = floor && floorUsd(floor)
  const facts = [
    floor ? `Floor ${floorText(floor)}${usd ? ` (${usd})` : ''}` : last ? `Last sold for ${formatPrice(last)} XCP` : null,
    supply && Number(supply) > 0 ? `Supply ${Number(supply).toLocaleString('en-US', { maximumFractionDigits: 0 })}` : null,
  ].filter(Boolean)
  const desc = facts.length ? facts.join(' · ') : `Buy and sell ${name} on Bitcoin.`
  return { title, description: desc, ...ogFields(title, desc, `/${encodeURIComponent(asset)}`, true) }
}

/**
 * A liquidity pool.
 *
 * The description is a FACT LINE, not a sentence. These pages are shared far
 * more than they are searched, and a share card has one job: say what this is
 * and how big it is. "Peer-to-peer trading on the Counterparty Decentralized
 * Exchange" — which is what every pool page said before this existed, having
 * no metadata of its own — tells a reader nothing about the pool they were
 * sent.
 */
export function buildPoolMetadata(
  lpAsset: string,
  pair: string,
  assetA: string,
  assetB: string,
  reserveA: number,
  reserveB: number,
  matches: number,
): Metadata {
  const title = `${pair.replace('_', ' / ')} pool`
  const desc = [
    `${formatPrice(reserveA)} ${assetA} · ${formatPrice(reserveB)} ${assetB}`,
    matches > 0 ? `${matches.toLocaleString()} swap${matches === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return { title, description: desc, ...ogFields(title, desc, `/${lpAsset}`, true) }
}

export function buildStaticMetadata(pageTitle: string, description?: string, path?: string): Metadata {
  const title = pageTitle
  const desc = description ?? DEFAULT_DESCRIPTION

  return {
    title,
    description: desc,
    ...ogFields(title, desc, path),
  }
}
