import useSWR from 'swr'
import { dexUrl, fetcher } from '@/lib/api/client'

const join = (path: string, more: string) => dexUrl(`${path}${path.includes('?') ? '&' : '?'}${more}`)

/** One numbered page of a history, keeping the last one up until the next arrives. */
export function useHistoryPage<T>(path: string, field: string, page: number, per: number) {
  const { data, isLoading, error, mutate } = useSWR<Record<string, T[]>>(join(path, `count=0&limit=${per}&offset=${(page - 1) * per}`), fetcher, {
    keepPreviousData: true, revalidateOnFocus: false, refreshInterval: page === 1 ? 60_000 : 0,
  })
  return { items: data?.[field] ?? [], loading: isLoading, failed: error != null, retry: () => void mutate() }
}

/** How many there are in all, where the endpoint can say. */
export function useHistoryTotal(path: string | null): number | null {
  const { data } = useSWR<{ total: number | null }>(path ? join(path, 'limit=1') : null, fetcher, { revalidateOnFocus: false, shouldRetryOnError: false })
  return data?.total ?? null
}
