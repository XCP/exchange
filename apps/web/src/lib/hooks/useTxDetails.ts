import useSWR from 'swr'
import { counterpartyUrl, fetcher } from '@/lib/api/client'
import type { FeedRow } from '@/lib/live-feed'
import { bundleOf, fillsOf, matchOf, type ChainDispense, type ChainMatch, type ChainTx } from '@/lib/tx-details'
import type { ChainOrder } from '@/lib/tx-story'

interface Reply<T> { result?: T }

/** What the chain adds to a row: who was on the other side, what else came with it, who filled it. */
export function useTxDetails(row: FeedRow) {
  // Settled history does not change, so there is nothing to look again for.
  const once = { revalidateOnFocus: false, shouldRetryOnError: false }
  const settled = !row.pending
  const orders = settled && (row.kind === 'order' || row.kind === 'match')
  const tx = useSWR<Reply<ChainTx>>(settled ? counterpartyUrl(`/transactions/${row.txHash}?verbose=true`) : null, fetcher, once)
  const matches = useSWR<Reply<ChainMatch[]>>(orders ? counterpartyUrl(`/orders/${row.txHash}/matches?verbose=true&limit=100`) : null, fetcher, once)
  const sales = useSWR<Reply<ChainDispense[]>>(settled && row.kind === 'dispenser' ? counterpartyUrl(`/dispensers/${row.txHash}/dispenses?verbose=true&limit=100`) : null, fetcher, once)
  const order = useSWR<Reply<ChainOrder>>(settled && row.kind === 'order' ? counterpartyUrl(`/orders/${row.txHash}`) : null, fetcher, once)
  const chain = tx.data?.result
  const found = matches.data?.result ?? []
  return {
    tx: chain,
    order: order.data?.result,
    match: row.kind === 'match' ? matchOf(row, found) : undefined,
    fills: row.kind === 'order' ? fillsOf(row, found, chain) : (sales.data?.result ?? []).map((d) => ({ key: d.tx_hash, who: d.destination, amount: Number(d.dispense_quantity_normalized), time: d.block_time })),
    bundle: bundleOf(chain),
    loading: tx.isLoading || matches.isLoading || sales.isLoading,
    failed: tx.error != null || matches.error != null || sales.error != null,
  }
}
