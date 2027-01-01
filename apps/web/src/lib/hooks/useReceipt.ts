import useSWR from 'swr'
import { counterpartyUrl, fetcher } from '@/lib/api/client'
import { useSettledSoon } from '@/lib/hooks/useSettledSoon'
import { outcomeOf, type Outcome, type SentOrder, type SentTx, type Trade } from '@/lib/receipt'

/** Not found only means not seen yet, so it is an answer, not an error that would stop the asking. */
const look = <T,>(url: string) => fetcher<{ result?: T }>(url).then((r) => r.result ?? null, () => null)

const EVERY = 20_000

/** Follows a sent transaction until it is settled, then stops asking. */
export function useReceipt(txid: string, trade: Trade): Outcome & { block: number | null } {
  const settled = (t?: SentTx | null) => !!t?.confirmed && t.valid != null
  const { data: tx } = useSWR(counterpartyUrl(`/transactions/${txid}?verbose=true`), look<SentTx>, { refreshInterval: (t) => (settled(t) ? 0 : EVERY) })
  const { data: order } = useSWR(settled(tx) && tx?.valid && trade.through === 'order' ? counterpartyUrl(`/orders/${txid}?verbose=true`) : null, look<SentOrder>, { refreshInterval: (o) => (o ? 0 : EVERY) })
  const outcome = outcomeOf(trade, tx, order)
  useSettledSoon(outcome.state === 'waiting' ? [txid] : [])
  return { ...outcome, block: settled(tx) ? tx!.block_index : null }
}
