import { useMemo } from 'react'
import useSWRInfinite from 'swr/infinite'
import { dexUrl, fetcher } from '@/lib/api/client'

const PAGE = 100

/**
 * A list that goes back as far as there is data, a page at a time. `path` is
 * the endpoint with its filters, and `field` where its rows are. The first page
 * keeps itself current; older ones do not change.
 */
export function useHistory<T>(path: string, field: string) {
  const { data, size, setSize, isLoading } = useSWRInfinite<Record<string, T[]>>(
    (page: number, before: Record<string, T[]> | null) =>
      before && (before[field]?.length ?? 0) < PAGE ? null : dexUrl(`${path}${path.includes('?') ? '&' : '?'}limit=${PAGE}&offset=${page * PAGE}`),
    fetcher,
    { refreshInterval: 60_000, revalidateOnFocus: false, shouldRetryOnError: false },
  )
  const items = useMemo(() => (data ?? []).flatMap((d) => d[field] ?? []), [data, field])
  return {
    items,
    isLoading,
    /** Whether anything older might be left. */
    older: data != null && (data.at(-1)?.[field]?.length ?? 0) === PAGE,
    fetching: data != null && data.length < size,
    load: () => void setSize((data?.length ?? 0) + 1),
  }
}
