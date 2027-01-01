import useSWR from 'swr'
import { dexUrl, fetcher } from '@/lib/api/client'

interface AssetSummary {
  dex: { total_trades: number } | null
  collection: { slug: string; name: string; total_assets: number } | null
}

/** The set an asset is filed under here, and how many trades it has ever had. */
export function useAssetSummary(asset: string | null) {
  const { data } = useSWR<AssetSummary>(asset ? dexUrl(`/asset/${encodeURIComponent(asset)}/rankings`) : null, fetcher, { revalidateOnFocus: false, shouldRetryOnError: false })
  return { trades: data?.dex?.total_trades ?? null, collection: data?.collection ?? null }
}
