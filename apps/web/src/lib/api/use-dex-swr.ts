import { useEffect, useRef } from 'react'
import useSWR, { type SWRConfiguration } from 'swr'
import { fetcher } from '@/lib/api/client'
import { useIndexerBlock } from '@/lib/hooks/useIndexerBlock'

/**
 * Block-aware SWR wrapper for xcpdex API reads.
 *
 * Uses the canonical URL as the SWR key (no `?_block=` suffix) so initial mount
 * fires once instead of double-fetching when `/block` resolves, and all clients
 * share the same edge cache key. When a genuinely new block arrives while the
 * tab is open, `mutate()` revalidates in place.
 */
export function useDexSWR<T>(url: string | null, options?: SWRConfiguration) {
  const block = useIndexerBlock()
  const swr = useSWR<T>(url, fetcher, options)
  const { mutate } = swr
  const prevBlockRef = useRef<number | null>(null)

  useEffect(() => {
    const prev = prevBlockRef.current
    prevBlockRef.current = block
    if (url != null && prev !== null && block !== null && block !== prev) {
      void mutate()
    }
  }, [block, mutate, url])

  return swr
}
