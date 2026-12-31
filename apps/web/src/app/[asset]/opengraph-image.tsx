import { fetchAssetFloor, fetchAssetInfo, fetchPool } from '@/lib/api/server'
import { floorText, floorUsd } from '@/lib/metadata'
import { shareImage } from '@/lib/share-image'

export const revalidate = 3600
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const alt = 'On XCP DEX'

export default async function Image({ params }: { params: Promise<{ asset: string }> }) {
  const name = decodeURIComponent((await params).asset)
  const pool = /^A\d+$/i.test(name) ? await fetchPool(name.toUpperCase()) : null
  if (pool) return shareImage({ name: `${pool.asset_a} / ${pool.asset_b}`, assets: [pool.asset_a, pool.asset_b], label: 'Liquidity pool', figure: `${pool.match_count.toLocaleString('en-US')} swaps` })
  const info = await fetchAssetInfo(name)
  const { floor, last } = await fetchAssetFloor(info?.asset ?? name)
  return shareImage({
    name: info?.asset_longname ?? name,
    assets: [info?.asset ?? name],
    label: floor ? 'Floor price' : 'Last sold for',
    figure: floor ? floorText(floor) : last ? `${last.toLocaleString('en-US', { maximumSignificantDigits: 4 })} XCP` : null,
    note: floor && floorUsd(floor),
  })
}
