import { fetchAssetState, fetchAssetInfo, fetchCoinPrices, fetchPool } from '@/lib/api/server'
import { floorText, floorUsd, headline } from '@/lib/metadata'
import { shareImage } from '@/lib/share-image'

export const revalidate = 3600
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const alt = 'On XCP DEX'

export default async function Image({ params }: { params: Promise<{ asset: string }> }) {
  const name = decodeURIComponent((await params).asset)
  const pool = /^A\d+$/i.test(name) ? await fetchPool(name.toUpperCase()) : null
  if (pool) {
    const swaps = `${pool.match_count.toLocaleString('en-US')} swap${pool.match_count === 1 ? '' : 's'}`
    const xcp = pool.asset_a === 'XCP' ? pool.reserve_a : pool.asset_b === 'XCP' ? pool.reserve_b : null
    const rate = xcp && (await fetchCoinPrices())?.xcp
    // Both sides of a pool are worth the same, so it is worth twice its XCP.
    const worth = xcp && rate ? `$${(xcp * rate * 2).toLocaleString('en-US', { maximumFractionDigits: 0 })}` : null
    return shareImage({ name: `${pool.asset_a} / ${pool.asset_b}`, assets: [pool.asset_a, pool.asset_b], label: 'Liquidity pool', figure: worth ?? swaps, note: worth && swaps })
  }
  const info = await fetchAssetInfo(name)
  const state = await fetchAssetState(info?.asset ?? name)
  return shareImage({
    name: info?.asset_longname ?? name,
    assets: [info?.asset ?? name],
    // XCP is money: its price in dollars, and then in bitcoin.
    ...(name.toUpperCase() === 'XCP' && state.floor?.usd
      ? { label: 'Price', figure: floorUsd(state.floor) ?? '', note: floorText(state.floor) }
      : headline({ ...state, supply: info?.supply_normalized, issued: info?.first_issuance_block_time })),
  })
}
