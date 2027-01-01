import { dexUrl } from '@/lib/api/client'
import { useDexSWR } from '@/lib/api/use-dex-swr'

export interface LatestDispenser {
  tx_hash: string
  asset: string
  asset_longname: string | null
  source: string
  give_quantity: number
  escrow_quantity: number
  give_remaining: number
  satoshi_price: number
  price: number
  dispense_count: number
  status: number
  block_index: number
  block_time: number
  collection_slug: string | null
  collection_name: string | null
}

export interface LatestDispense {
  tx_hash: string
  dispense_index: number
  dispenser_tx_hash: string
  source: string
  destination: string
  asset: string
  asset_longname: string | null
  dispense_quantity: number
  /** Original output payment, repeated across assets; never sum it. */
  btc_amount: number
  quote_volume: number
  payment_asset_count: number
  price: number
  block_index: number
  block_time: number
  collection_slug: string | null
  collection_name: string | null
}

export interface DispenserFilters {
  asset?: string
  source?: string
  tag?: string
  status?: string
  offset?: number
  includeHidden?: boolean
  sort?: string
  /**
   * Skip the exact result total. COUNT(*) over the dispense ledger is
   * O(matching rows) and cannot be indexed away -- it reads 414,659 rows to
   * produce one number. Pass false from anywhere that shows a fixed number of
   * rows and no pagination.
   */
  includeTotal?: boolean
}

function buildDispensersUrl(filters?: DispenserFilters, limit: number = 250): string {
  const params = new URLSearchParams()
  params.set('limit', String(limit))
  if (filters?.status) params.set('status', filters.status)
  if (filters?.asset) {
    params.set('asset', filters.asset)
    params.set('exact', '1')
  }
  if (filters?.source) params.set('source', filters.source)
  if (filters?.tag) params.set('tag', filters.tag)
  if (filters?.offset) params.set('offset', String(filters.offset))
  // Hidden is for lists to browse. Asked about one asset by name, what it has is the answer.
  if (filters?.includeHidden || filters?.asset) params.set('include_hidden', '1')
  if (filters?.sort) params.set('sort', filters.sort)
  if (filters?.includeTotal === false) params.set('count', '0')
  const qs = params.toString()
  return dexUrl(`/dispensers/latest?${qs}`)
}

function buildDispensesUrl(filters?: DispenserFilters, limit: number = 250): string {
  const params = new URLSearchParams()
  params.set('limit', String(limit))
  if (filters?.asset) {
    params.set('asset', filters.asset)
    params.set('exact', '1')
  }
  if (filters?.tag) params.set('tag', filters.tag)
  if (filters?.offset) params.set('offset', String(filters.offset))
  // Hidden is for lists to browse. Asked about one asset by name, what it has is the answer.
  if (filters?.includeHidden || filters?.asset) params.set('include_hidden', '1')
  if (filters?.sort) params.set('sort', filters.sort)
  if (filters?.includeTotal === false) params.set('count', '0')
  const qs = params.toString()
  return dexUrl(`/dispenses/latest?${qs}`)
}

export function useDispensersLatest(filters?: DispenserFilters, limit: number = 250) {
  const { data, error, isLoading } = useDexSWR<{ dispensers: LatestDispenser[]; total: number }>(
    buildDispensersUrl(filters, limit),
    { keepPreviousData: true }
  )
  return {
    dispensers: data?.dispensers ?? [],
    total: data?.total ?? 0,
    error,
    isLoading,
  }
}

export function useDispensesLatest(filters?: DispenserFilters, limit: number = 250) {
  const { data, error, isLoading } = useDexSWR<{ dispenses: LatestDispense[]; total: number }>(
    buildDispensesUrl(filters, limit),
    { keepPreviousData: true }
  )
  return {
    dispenses: data?.dispenses ?? [],
    total: data?.total ?? 0,
    error,
    isLoading,
  }
}
