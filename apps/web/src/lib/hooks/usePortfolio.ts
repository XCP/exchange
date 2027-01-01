import useSWR from 'swr'
import { fetcher, dexUrl, counterpartyUrl } from '@/lib/api/client'
import { useDexSWR } from '@/lib/api/use-dex-swr'
import { isPositive } from '@/utils/numeric'

interface PortfolioOrder {
  pair: string
  base_asset: string
  quote_asset: string
  side: string
  price: number
  amount: number
  give_remaining: number
  get_remaining: number
  remaining: number
  block_time: number
  tx_hash: string
  expire_index: number | null
  status: string
}

interface OrdersResponse {
  address: string
  orders: PortfolioOrder[]
}

export function usePortfolioOrders(address: string | null) {
  const { data, error, isLoading } = useDexSWR<OrdersResponse>(
    address ? dexUrl(`/portfolio/${address}/orders`) : null
  )
  return { orders: data?.orders ?? [], error, isLoading }
}

interface PortfolioDispenser {
  tx_hash: string
  asset: string
  source: string
  give_quantity_normalized: string
  give_remaining_normalized: string
  satoshirate: number
  price_normalized: string
  status: number
  dispense_count: number
  block_time: number
}

interface DispensersResponse {
  address: string
  dispensers: PortfolioDispenser[]
}

export function usePortfolioDispensers(address: string | null) {
  const { data, error, isLoading } = useDexSWR<DispensersResponse>(
    address ? dexUrl(`/portfolio/${address}/dispensers`) : null
  )
  return { dispensers: data?.dispensers ?? [], error, isLoading }
}

interface CounterpartyBalance {
  asset: string
  asset_longname: string | null
  /** Set when it is tied to one coin rather than held by the address as a whole. */
  utxo: string | null
  quantity: number
  quantity_normalized: string
}

interface CounterpartyBalancesResponse {
  result: CounterpartyBalance[]
  next_cursor?: number | string | null
}

const MOST_PAGES = 5

/** All of it: some hold over a thousand different tokens, and the node hands out a thousand at a time. */
async function allBalances(url: string): Promise<CounterpartyBalancesResponse> {
  const result: CounterpartyBalance[] = []
  let cursor: number | string | null | undefined
  for (let i = 0; i < MOST_PAGES; i++) {
    const page = (await fetcher(cursor == null ? url : `${url}&cursor=${cursor}`)) as CounterpartyBalancesResponse
    result.push(...(page.result ?? []))
    cursor = page.next_cursor
    if (cursor == null) break
  }
  return { result }
}

export function usePortfolioBalances(address: string | null) {
  const { data, error, isLoading } = useSWR<CounterpartyBalancesResponse>(
    address ? counterpartyUrl(`/addresses/${address}/balances?verbose=true&limit=1000`) : null,
    allBalances,
    { refreshInterval: 60_000 }
  )
  const balances = (data?.result ?? []).filter((b) => b.utxo == null && isPositive(b.quantity_normalized))
  return { balances, error, isLoading }
}

export interface PortfolioBid {
  pair: string
  base_asset: string
  quote_asset: string
  price: number
  amount: number
  source: string
  block_time: number
  tx_hash: string
  expire_index: number | null
}

interface BidsResponse {
  address: string
  asset_count: number
  bids: PortfolioBid[]
}

export function usePortfolioBids(address: string | null) {
  const { data, error, isLoading } = useDexSWR<BidsResponse>(
    address ? dexUrl(`/portfolio/${address}/bids`) : null
  )
  return { bids: data?.bids ?? [], error, isLoading }
}

/** What something last went for in each place, and the least it is for sale at now. */
export interface PortfolioValue {
  asset: string
  xcp_price: number | null
  xcp_time: number | null
  btc_price: number | null
  btc_time: number | null
  dispense_price: number | null
  dispense_time: number | null
  dispenser_floor: number | null
  order_floor: number | null
}

export function usePortfolioValues(address: string | null) {
  const { data, error, isLoading } = useDexSWR<{ values: PortfolioValue[] }>(address ? dexUrl(`/portfolio/${address}/values`) : null)
  return { values: data?.values ?? [], error, isLoading }
}
