import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'
import { assetExists, fetchAssetFacts, fetchAssetState, fetchAssetInfo, fetchPool } from '@/lib/api/server'
import { buildPoolMetadata } from '@/lib/metadata'
import PoolDetailPage from '@/components/pool/pool-detail'
import { buildAssetMetadata } from '@/lib/metadata'
import { AssetFacts } from '@/components/asset-facts'
import { AssetHome } from '@/components/home/asset-home'
import { properName } from '@/lib/proper-name'

interface Props {
  params: Promise<{ asset: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// Metadata and the page use the same pool snapshot. Production service-binding
// reads bypass Next's fetch memoization; share the parsed result only for this
// render, including null, so a later request can retry or see changed reserves.
const loadPool = cache(fetchPool)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { asset } = await params

  // An LP token is an asset like any other, so it shares this namespace — and
  // it wants a completely different card. Checked first because a pool has a
  // pair and reserves to describe, where the generic asset card would report
  // a supply nobody holds on purpose.
  const pool = await loadPool(asset.toUpperCase())
  if (pool) {
    return buildPoolMetadata(
      asset.toUpperCase(),
      pool.pair,
      pool.asset_a,
      pool.asset_b,
      pool.reserve_a,
      pool.reserve_b,
      pool.match_count,
    )
  }

  // Metadata must not become the slowest thing on the page, and each of these gives null rather than throwing.
  const info = await fetchAssetInfo(asset)
  const state = await fetchAssetState(info?.asset ?? asset)
  return buildAssetMetadata(info?.asset_longname ?? info?.asset ?? decodeURIComponent(asset), { ...state, supply: state.supply ?? info?.supply_normalized, issued: info?.first_issuance_block_time })
}

export default async function Page({ params, searchParams }: Props) {
  const { asset } = await params
  /**
   * A name nobody has ever issued is not a page. It used to render the full
   * asset layout with every panel empty and return 200, which told crawlers
   * that /fdssafdsfsda was a real thing.
   *
   * Only a definite "no" 404s. If Counterparty is unreachable the page still
   * renders — the client fetches its own data anyway, and a transient upstream
   * failure must not cache a 404 over a real asset.
   */
  const upper = asset.toUpperCase()
  // A liquidity-pool token gets the pool view rather than the asset view.
  // Both are pages about an asset; only one of them is useful about this one.
  const pool = await loadPool(upper)
  if (pool) return <PoolDetailPage lpAsset={upper} />
  const name = decodeURIComponent(asset)
  // What the page itself will ask for: a subasset's own name as typed, anything else in capitals.
  const key = name.includes('.') ? name : upper
  const [exists, facts] = await Promise.all([assetExists(asset), fetchAssetFacts(key)])
  if (exists === 'no') notFound()
  // Typed in other capitals, it goes to the address with its real name, which is what the forms look things up by.
  const real = properName(name, facts.info)
  if (real !== name) {
    const query = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => [v ?? []].flat().map((one) => [k, one])))
    redirect(`/${encodeURIComponent(real)}${query.size ? `?${query}` : ''}`)
  }
  return <AssetFacts asset={key} {...facts}><AssetHome asset={name} /></AssetFacts>
}
