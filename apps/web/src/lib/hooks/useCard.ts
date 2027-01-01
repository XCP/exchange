import useSWR from 'swr'
import { fetcher } from '@/lib/api/client'

interface CardResponse {
  result: { asset: string; collection: string; collection_name: string | null; series: number | null; card: number | null; artist: string | null }
}

/**
 * Where a card belongs, from DigiRare's curated catalogue. Most tokens are in
 * no collection and it answers 404 for those, which is an answer and not
 * something to retry.
 */
export function useCard(asset: string) {
  const { data, isLoading } = useSWR<CardResponse>(
    asset ? `https://api.digirare.com/v1/assets/${encodeURIComponent(asset)}` : null,
    fetcher,
    { revalidateOnFocus: false, shouldRetryOnError: false, dedupingInterval: 600_000 },
  )
  return { card: data?.result?.asset === asset ? data.result : null, isLoading }
}
