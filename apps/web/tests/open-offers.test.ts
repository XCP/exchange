import { describe, expect, it } from 'vitest'
import { placeIn } from '@/components/home/history-pager'
import { dispensePayments, marketTrades, openDispensers, openOrders } from '@/lib/open-offers'
import type { LatestDispense, LatestDispenser } from '@/lib/hooks/useDispensersLatest'
import type { LatestOrder } from '@/lib/hooks/useLatestOrders'

const order = (over: Partial<LatestOrder>) => ({
  tx_hash: 'a', pair: 'CARD_XCP', base_asset: 'CARD', quote_asset: 'XCP', side: 'ask', price: 2, amount: 20, remaining: 20,
  status: 'open', expire_index: 200, block_time: 1, ...over,
}) as LatestOrder

describe('openOrders', () => {
  it('keeps only what someone could still fill', () => {
    const rows = openOrders([
      order({ tx_hash: 'open' }),
      order({ tx_hash: 'filled', status: 'filled', remaining: 0 }),
      order({ tx_hash: 'cancelled', status: 'cancelled' }),
      order({ tx_hash: 'crumb', remaining: 0.001 }),
      order({ tx_hash: 'expired', expire_index: 100 }),
      order({ tx_hash: 'bitcoin', quote_asset: 'BTC' }),
    ], 100)
    expect(rows.map((r) => r.key)).toEqual(['open'])
  })

  it('shows what is left, and how far along it is', () => {
    const [row] = openOrders([order({ remaining: 15 })], null)
    expect(row).toMatchObject({ amount: 15, paid: { amount: 30, asset: 'XCP' }, state: '25% filled', offer: true })
  })
})

describe('openDispensers', () => {
  it('leaves out empty ones and says how much has sold', () => {
    const d = (left: number) => ({ tx_hash: `${left}`, asset: 'CARD', source: 's', price: 0.001, give_remaining: left, escrow_quantity: 4 }) as LatestDispenser
    expect(openDispensers([d(0), d(3), d(4)]).map((r) => r.state)).toEqual(['25% sold', 'Open'])
  })
})

describe('dispensePayments', () => {
  const part = (tx: string, asset: string, btc: number) =>
    ({ tx_hash: tx, asset, dispense_quantity: 3, quote_volume: btc, destination: 'd', block_time: 1 }) as LatestDispense

  it('folds one payment for several assets into its total, without a price', () => {
    const rows = dispensePayments([part('a', 'CARD', 0.25), part('a', 'XCP', 0.5), part('b', 'CARD', 0.25)])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ label: 'XCP + 1 more', amount: null, paid: { amount: 0.75 }, href: '/XCP' })
    expect(rows[1]).toMatchObject({ label: 'CARD', amount: 3 })
  })

  it('says one asset of a shared payment was part of a bundle, rather than making up its price', () => {
    const [row] = dispensePayments([{ ...part('a', 'XCP', 0.5), payment_asset_count: 3 }])
    expect(row).toMatchObject({ amount: 3, paid: null, bundle: 3 })
    expect(dispensePayments([{ ...part('b', 'XCP', 0.5), payment_asset_count: 1 }])[0].bundle).toBeUndefined()
  })
})

describe('lists that page', () => {
  it('keeps orders placed to stay open until cancelled', () => {
    expect(openOrders([order({ expire_index: null })], 100)).toHaveLength(1)
  })

  it('reads a trade from the whole market', () => {
    const [row] = marketTrades([{ id: 7, kind: 'pool', tx_hash: 't', block_time: 5, base_asset: 'A123', quote_asset: 'XCP', base_asset_longname: 'PEPE.ONE', quote_asset_longname: null, side: 'sell', price: 2, amount: 3, taker: 'me' }])
    expect(row).toMatchObject({ verb: 'Sell', label: 'PEPE.ONE', paid: { amount: 6, asset: 'XCP' }, state: 'Completed', source: 'me' })
  })

  it('keeps its place in the address, and nothing there for the first page', () => {
    const changes: Record<string, string | null>[] = []
    const at = (query: string) => placeIn(new URLSearchParams(query), (c) => changes.push(c))
    expect(at('page=12&per=50')[0]).toEqual({ page: 12, per: 50 })
    expect(at('page=-1&per=7')[0]).toEqual({ page: 1, per: 25 })
    at('')[1]({ page: 3, per: 25 })
    at('')[1]({ page: 1, per: 100 })
    expect(changes).toEqual([{ page: '3', per: null }, { page: null, per: '100' }])
  })
})
