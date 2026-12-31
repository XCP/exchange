import { useMemo } from 'react'
import useSWR from 'swr'
import { fetcher, dexUrl } from '@/lib/api/client'

export interface MempoolEntry {
  tx_hash: string
  /** order | match | dispense | dispenser | send | issuance | destruction | sweep */
  kind: string
  event: string
  timestamp: number | null
  source: string | null
  asset: string | null
  give_asset: string | null
  get_asset: string | null
  give_quantity: number | null
  get_quantity: number | null
  destination: string | null
  dispenser_tx_hash: string | null
  /** The seller is closing this dispenser. Missing until the API that sends it is live. */
  dispenser_closing?: boolean
  btc_amount: number | null
  /** Display units. Null when the asset's divisibility could not be
   *  established — the API returns null rather than guessing, because a wrong
   *  number here is unrecoverable and a missing one is not. */
  give_quantity_normalized: number | null
  get_quantity_normalized: number | null
}

interface MempoolResponse {
  entries: MempoolEntry[]
  count: number
  upstream_ok: boolean
}

/**
 * What is currently in flight, from our own edge-cached endpoint.
 *
 * This used to be a direct browser call to Counterparty's public node, once
 * per open tab every 15 seconds. That scales with our traffic and costs
 * someone else's infrastructure, so the fan-out now collapses at our edge
 * instead — see apps/api/src/routes/mempool.ts.
 *
 * The poll interval stays short because this is the one dataset on the site
 * that decays into a WRONG answer rather than a merely stale one: a dispenser
 * someone else is already draining, an order about to fill. The endpoint's own
 * 10s TTL is what actually bounds upstream load, so polling faster here costs
 * us nothing beyond a conditional request.
 */
export function useMempool(kind?: string) {
  const { data, isLoading } = useSWR<MempoolResponse>(
    dexUrl(`/mempool${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`),
    fetcher,
    {
      refreshInterval: 15_000,
      dedupingInterval: 10_000,
      // A mempool read that fails must leave the page working. It is an
      // enrichment, never a dependency.
      shouldRetryOnError: false,
      keepPreviousData: true,
    }
  )

  return {
    entries: data?.entries ?? [],
    count: data?.count ?? 0,
    upstreamOk: data?.upstream_ok ?? true,
    isLoading,
  }
}

/** What counts as trading here. Sends, burns and issuances belong on an explorer. */
const TRADING = new Set(['order', 'match', 'dispense', 'dispenser'])

/** The mempool as a trader cares about it: orders, matches, dispensers and dispenses. */
export function useTradingMempool() {
  const { entries, upstreamOk, isLoading } = useMempool()
  const trading = useMemo(() => entries.filter((e) => TRADING.has(e.kind)), [entries])
  return { entries: trading, count: trading.length, upstreamOk, isLoading }
}

/**
 * Dispensers with something unconfirmed in flight: a buy, or the seller closing.
 *
 * A dispenser is first-come, first-served at the block level: two payments in
 * the same block are paid in transaction order, and a dispenser holding one lot
 * pays the first and refunds nobody. Sending BTC to a dispenser somebody else
 * is already draining is the single most expensive mistake the buy form can
 * let you make — the money leaves, the asset does not arrive.
 *
 * This does NOT hide the dispenser. It marks it, and the form routes around it
 * when it can. Hiding would be a lie in the other direction: a mempool dispense
 * can be replaced, dropped, or mined against a dispenser deep enough to serve
 * both buyers, and a row vanishing with no explanation is worse than a row that
 * says why it is greyed.
 *
 * A closing dispenser still pays, until five blocks after its close confirms.
 * A payment that lands later than that gets nothing, so it is treated the same.
 */
export function useDispensersInFlight(): { buying: Set<string>; closing: Set<string> } {
  const { entries } = useMempool('dispense,dispenser')
  return useMemo(() => {
    const buying = new Set<string>(), closing = new Set<string>()
    for (const e of entries) {
      if (!e.dispenser_tx_hash) continue
      if (e.kind === 'dispense') buying.add(e.dispenser_tx_hash)
      else if (e.dispenser_closing) closing.add(e.dispenser_tx_hash)
    }
    return { buying, closing }
  }, [entries])
}

/**
 * Your own transactions that are broadcast but not yet confirmed.
 *
 * The portfolio tables are built from our indexed database, which by
 * definition only knows about confirmed state — so an order you placed ten
 * seconds ago simply was not there, and the honest reading of an empty table
 * was "it did not work". These fill that gap without pretending the
 * transaction has settled.
 */
export function useMyPending(address: string | null | undefined, kind?: string) {
  const { entries } = useMempool(kind)
  if (!address) return []
  return entries.filter((e) => e.source === address)
}
