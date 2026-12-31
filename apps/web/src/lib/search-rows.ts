import type { SearchResponse } from '@/lib/hooks/useSearch'
import { getQuoteRank } from '@/utils/trading-pair'

export interface FoundAsset {
  asset: string
  name: string
  /** How it can be traded, in words. */
  note: string
  last: { price: number; unit: string } | null
}

const nearness = (r: FoundAsset, q: string) => {
  const names = [r.name.toUpperCase(), r.asset.toUpperCase()]
  if (names.includes(q)) return 0
  if (names.some((n) => n.startsWith(q))) return 1
  return names.some((n) => n.includes(q)) ? 2 : 3
}

/**
 * One row per asset. The server answers with markets, dispensers and pools
 * apart, but all of them now live on the asset's own page, so one that has all
 * three would otherwise be listed three times with the same destination.
 */
export function searchRows(data: SearchResponse, query: string): FoundAsset[] {
  const q = query.trim().toUpperCase()
  const found = new Map<string, { name: string; dispensers: number; pools: number; last: (FoundAsset['last'] & { rank: number }) | null }>()
  const at = (asset: string, longname?: string | null) => {
    const had = found.get(asset) ?? { name: asset, dispensers: 0, pools: 0, last: null }
    if (longname) had.name = longname
    found.set(asset, had)
    return had
  }
  for (const p of data.pairs) {
    const row = at(p.base_asset, p.base_asset_longname)
    // XCP first: it is what most things trade in, while a price in bitcoin is often years old.
    const rank = p.quote_asset === 'XCP' ? -1 : getQuoteRank(p.quote_asset)
    if (p.last_price != null && (!row.last || rank < row.last.rank)) row.last = { price: p.last_price, unit: p.quote_asset, rank }
  }
  for (const d of data.dispensers) at(d.asset, d.asset_longname).dispensers = d.active_dispensers
  for (const p of data.pools) {
    // The other side of a pool is not what was searched for.
    for (const side of [p.asset_a, p.asset_b]) if (found.has(side) || side.toUpperCase().includes(q)) at(side).pools++
  }
  for (const a of data.assets) at(a.asset, a.asset_longname)

  return [...found].map(([asset, f]) => ({
    asset,
    name: f.name,
    note: [f.dispensers > 0 && `${f.dispensers} ${f.dispensers === 1 ? 'dispenser' : 'dispensers'}`, f.pools > 0 && (f.pools === 1 ? 'pool' : `${f.pools} pools`)].filter(Boolean).join(', '),
    last: f.last && { price: f.last.price, unit: f.last.unit },
  })).sort((a, b) => nearness(a, q) - nearness(b, q))
}
