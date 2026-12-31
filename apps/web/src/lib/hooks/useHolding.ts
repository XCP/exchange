import useSWR from 'swr'
import { counterpartyUrl, fetcher } from '@/lib/api/client'

interface Balance { quantity_normalized: string }

/** How much of an asset an address has now; null while that is not known. Anything it has up for sale is not counted. */
export function useHolding(address: string | null | undefined, asset: string): { held: number | null; failed: boolean; retry: () => void } {
  const { data, error, mutate } = useSWR<{ result?: Balance[] }>(
    address ? counterpartyUrl(`/addresses/${address}/balances/${encodeURIComponent(asset)}?verbose=true`) : null, fetcher,
    { revalidateOnFocus: false, shouldRetryOnError: false },
  )
  return { held: data?.result ? data.result.reduce((sum, b) => sum + Number(b.quantity_normalized), 0) : null, failed: !data && !!error, retry: () => void mutate() }
}
