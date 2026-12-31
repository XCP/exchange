import { dexUrl } from '@/lib/api/client'
import { useDexSWR } from '@/lib/api/use-dex-swr'

export interface LatestOrder {
  tx_hash: string
  pair: string
  base_asset: string
  quote_asset: string
  source: string
  side: string
  price: number
  amount: number
  give_quantity: number
  get_quantity: number
  give_remaining: number
  get_remaining: number
  remaining: number
  /** Null for one placed to stay open until cancelled. */
  expire_index: number | null
  block_index: number
  block_time: number
  status: string
  base_asset_longname: string | null
  quote_asset_longname: string | null
  collection_slug: string | null
  collection_name: string | null
}

interface LatestOrdersResponse {
  orders: LatestOrder[]
  total: number
}

export type OrderTab = 'all' | 'open' | 'filled' | 'expiring' | 'expired' | 'cancelled'

export interface OrderFilters {
  asset?: string
  baseAsset?: string
  quoteAsset?: string
  source?: string
  tag?: string
  side?: string
  sort?: string
  offset?: number
  includeHidden?: boolean
  /**
   * Skip the exact result total. COUNT(*) over a status is O(matching rows)
   * and cannot be indexed away -- 'filled' costs 519,986 rows read and 309ms
   * to produce one number. Pass false from anywhere that shows a fixed number
   * of rows and no pagination.
   */
  includeTotal?: boolean
}

function buildUrl(tab: OrderTab, filters?: OrderFilters): string {
  const params = new URLSearchParams()

  if (tab === 'open' || tab === 'filled' || tab === 'cancelled') {
    params.set('status', tab)
  } else if (tab === 'expired') {
    params.set('status', 'expired')
    params.set('sort', 'expire_index:desc')
  } else if (tab === 'expiring') {
    params.set('status', 'open')
    params.set('sort', 'expire_index:asc')
  }

  if (filters?.asset) {
    params.set('asset', filters.asset)
  }
  if (filters?.baseAsset) {
    params.set('base_asset', filters.baseAsset)
  }
  if (filters?.quoteAsset) {
    params.set('quote_asset', filters.quoteAsset)
  }
  if (filters?.asset || filters?.baseAsset || filters?.quoteAsset) {
    params.set('exact', '1')
  }
  if (filters?.source) {
    params.set('source', filters.source)
  }
  if (filters?.tag) {
    params.set('tag', filters.tag)
  }
  if (filters?.side) {
    params.set('side', filters.side)
  }
  if (filters?.sort) {
    params.set('sort', filters.sort)
  }
  if (filters?.offset) {
    params.set('offset', String(filters.offset))
  }
  // Hidden is for lists to browse. Asked about one asset by name, its orders are the answer.
  if (filters?.includeHidden || filters?.asset || filters?.baseAsset) {
    params.set('include_hidden', '1')
  }
  if (filters?.includeTotal === false) {
    params.set('count', '0')
  }

  const qs = params.toString()
  return dexUrl(`/orders/latest${qs ? `?${qs}` : ''}`)
}

/** Null filters ask for nothing at all. */
export function useLatestOrders(tab: OrderTab, filters?: OrderFilters | null) {
  const { data, error, isLoading } = useDexSWR<LatestOrdersResponse>(
    filters === null ? null : buildUrl(tab, filters)
  )

  return {
    orders: data?.orders ?? [],
    total: data?.total ?? 0,
    error,
    isLoading,
  }
}
