import type { Metadata } from 'next'

const DEFAULT_DESCRIPTION = 'Buy and sell XCP, Rare Pepes and every other Counterparty token.'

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

/** The last one sold, for XCP on the DEX or for BTC at a dispenser. */
export interface LastSale { amount: number; unit: 'XCP' | 'BTC'; time: number | null }

export function latestSale(...sales: (LastSale | null)[]): LastSale | null {
  return sales.filter((s) => s != null && s.amount > 0).reduce<LastSale | null>((a, b) => (!a || (b!.time ?? 0) > (a.time ?? 0) ? b : a), null)
}

/** A fairminter anyone can mint from now: XCP for one, and how far along it is. */
export interface OpenMint { price: number; minted: number | null; cap: number | null }

/** Everything ever traded, on whichever side saw more of it. */
export interface Traded { amount: number; unit: 'XCP' | 'BTC'; usd: number; sales: number }

export interface AssetState {
  floor?: Floor | null
  mint?: OpenMint | null
  last?: LastSale | null
  traded?: Traded | null
  /** Dollars for one, where enough of it trades for that to hold for all of it. */
  rate?: number | null
  supply?: string | null
  /** Seconds. */
  issued?: number | null
}

const count = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 })
const month = (time: number) => new Date(time * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
/** A size as a message has room for it: 10.2M, not 10,239,070.0045. */
const compact = (n: number) => (n >= 1000 ? n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }) : formatPrice(n))
const dollars = (usd: number) => `$${usd.toLocaleString('en-US', usd >= 1000 ? { maximumFractionDigits: 0 } : usd >= 0.01 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 2 })}`
const tradedText = (t: Traded) => `${compact(Number(t.amount.toPrecision(3)))} ${t.unit}`

/** What a market cap is for: many alike, not a few cards whose floor says nothing of the rest. */
const COIN_SUPPLY = 100_000
/** Smaller than these, in dollars, is nothing to lead with. */
const WORTH_SAYING = { cap: 10_000, floor: 5, traded: 1_000 }

interface Headline {
  kind: 'price' | 'cap' | 'floor' | 'mint' | 'traded' | 'last' | 'supply'
  label: string
  figure: string
  note: string | null
  /** What goes after the name in a title. */
  title: string | null
}

/** The one fact a shared card leads with: the strongest there is, and otherwise the plainest that is true. */
export function headline(asset: string, { floor, mint, last, traded, rate, supply, issued }: AssetState): Headline | null {
  const many = Number(supply) || 0
  const cap = rate ? rate * many : 0
  const capText = `$${compact(cap)} market cap`
  // XCP is money: people know it by its price in dollars.
  if (asset === 'XCP' && floor?.usd) return { kind: 'price', label: 'Price', figure: dollars(floor.usd), note: cap ? capText : floorText(floor), title: dollars(floor.usd) }
  if (rate && many >= COIN_SUPPLY && cap >= WORTH_SAYING.cap) return { kind: 'cap', label: 'Market cap', figure: `$${compact(cap)}`, note: `${dollars(rate)} each`, title: capText }
  const asked: Headline | null = floor ? { kind: 'floor', label: 'Floor price', figure: floorText(floor), note: floorUsd(floor), title: floorText(floor) } : null
  if (asked && (floor?.usd == null || floor.usd >= WORTH_SAYING.floor)) return asked
  if (mint && !floor) return { kind: 'mint', label: 'Minting now', figure: mint.price > 0 ? `${formatPrice(mint.price)} XCP` : 'Free', note: mint.cap ? `${count(mint.minted ?? 0)} of ${count(mint.cap)} minted` : null, title: 'Minting now' }
  const sold: Headline | null = last ? { kind: 'last', label: 'Last sale', figure: `${formatPrice(last.amount)} ${last.unit}`, note: last.time ? month(last.time) : null, title: null } : null
  // One sale can be most of what was ever traded, and then it says more.
  if (traded && traded.usd >= WORTH_SAYING.traded && !(sold && !floor && last?.unit === traded.unit && last.amount * 3 >= traded.amount)) {
    return { kind: 'traded', label: 'Traded', figure: tradedText(traded), note: `${count(traded.sales)} sale${traded.sales === 1 ? '' : 's'}`, title: `${tradedText(traded)} traded` }
  }
  return asked ?? sold ?? (many > 0 ? { kind: 'supply', label: 'Supply', figure: count(many), note: issued ? `Issued ${month(issued)}` : null, title: null } : null)
}

/** An amount of money as a card has room for it. */
export function floorText({ amount, unit }: Floor): string {
  return `${formatPrice(amount)} ${unit}`
}

export function floorUsd({ usd }: Floor): string | null {
  return usd == null ? null : dollars(usd)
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
  state: AssetState = {},
): Metadata {
  // The number belongs in the title: it is what a tab, a search result and a share all show first.
  const name = shortName(asset)
  const { floor, traded, supply } = state
  const first = headline(asset, state)
  const title = first?.title ? `${name} · ${first.title}` : name
  const many = Number(supply) > 0 && first?.kind !== 'supply' && first?.kind !== 'cap' ? `Supply ${count(Number(supply))}` : null
  const volume = traded && traded.usd >= WORTH_SAYING.traded && first?.kind !== 'traded' ? `${tradedText(traded)} traded` : null
  // What the title has said already is not said again.
  const facts = (!first ? [] : {
    price: [floor && floorText(floor), first.note !== (floor && floorText(floor)) ? first.note : null],
    cap: [first.note, volume],
    floor: [first.note && `Floor price ${first.note}`, volume, many],
    mint: [first.figure, first.note],
    traded: [first.note, floor && `Floor price ${floorText(floor)}`, many],
    last: [[`${first.label} ${first.figure}`, first.note].filter(Boolean).join(', '), volume, many],
    supply: [`Supply ${first.figure}`, first.note],
  }[first.kind]).filter(Boolean)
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
    `${compact(reserveA)} ${assetA} and ${compact(reserveB)} ${assetB}`,
    matches > 0 ? `${matches.toLocaleString()} swap${matches === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return { title, description: desc, ...ogFields(title, desc, `/${lpAsset}`, true) }
}

/** `share` is for when the title answers a search, which is too much for a message. */
export function buildStaticMetadata(pageTitle: string, description?: string, path?: string, share = pageTitle): Metadata {
  const title = pageTitle
  const desc = description ?? DEFAULT_DESCRIPTION

  return {
    title,
    description: desc,
    ...ogFields(share, desc, path),
  }
}
