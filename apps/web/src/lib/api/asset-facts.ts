import { fetcher } from '@/lib/api/client'

const facts = (asset: string, kind: 'info' | 'holders') => `/api/asset/${encodeURIComponent(asset)}?part=${kind}`

/**
 * Public facts about an asset, from the node or, when it turns this browser
 * away, from our own server. The node limits each visitor, and someone opening
 * page after page meets that limit; these answers are the same for everyone,
 * so ours can be cached and shared.
 */
export const factsFetcher = (asset: string, kind: 'info' | 'holders') => async <T>(url: string): Promise<T> => {
  try {
    return await fetcher<T>(url)
  } catch {
    return fetcher<T>(facts(asset, kind))
  }
}
