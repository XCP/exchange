import { describe, expect, it } from 'vitest'
import { mempoolRows } from '@/lib/live-feed'
import type { MempoolEntry } from '@/lib/hooks/useMempool'

const entry = (over: Partial<MempoolEntry>): MempoolEntry => ({
  tx_hash: 'a', kind: 'order', event: 'OPEN_ORDER', timestamp: 1, source: null, asset: null, give_asset: null, get_asset: null,
  give_quantity: null, get_quantity: null, destination: null, dispenser_tx_hash: null, btc_amount: null,
  give_quantity_normalized: null, get_quantity_normalized: null, ...over,
})

describe('mempoolRows', () => {
  it('reads giving XCP for a card as a buy, and the reverse as a sale', () => {
    const buy = entry({ give_asset: 'XCP', get_asset: 'CARD', give_quantity_normalized: 2, get_quantity_normalized: 4, timestamp: 2 })
    const sell = entry({ tx_hash: 'b', give_asset: 'CARD', get_asset: 'XCP', give_quantity_normalized: 4, get_quantity_normalized: 2 })
    expect(mempoolRows([sell, buy]).map((r) => [r.verb, r.asset, r.amount, r.paid?.amount])).toEqual([['Buy', 'CARD', 4, 2], ['Sell', 'CARD', 4, 2]])
  })

  it('leaves out orders paid in bitcoin, but not payments to dispensers', () => {
    const order = entry({ give_asset: 'XCP', get_asset: 'BTC', give_quantity_normalized: 2, get_quantity_normalized: 1 })
    const paid = entry({ tx_hash: 'b', kind: 'dispense', event: 'DISPENSE', asset: 'XCP', btc_amount: 1000 })
    expect(mempoolRows([order, paid]).map((r) => r.key)).toEqual(['b'])
  })

  it('separates a new dispenser from a change to one', () => {
    const rows = mempoolRows([entry({ kind: 'dispenser', event: 'OPEN_DISPENSER', asset: 'XCP', timestamp: 2 }), entry({ tx_hash: 'b', kind: 'dispenser', event: 'DISPENSER_UPDATE', asset: 'XCP' })])
    expect(rows.map((r) => r.verb)).toEqual(['Sell', 'Update'])
  })
})

describe('picking a pending order', () => {
  it('repeats the trade instead of answering it, since it is about to fill', () => {
    const [row] = mempoolRows([{ kind: 'order', tx_hash: 'a', give_asset: 'XCP', get_asset: 'CARD', give_quantity_normalized: 16, get_quantity_normalized: 1 } as MempoolEntry])
    expect(row.trade).toMatchObject({ kind: 'swap', give: 'XCP', get: 'CARD' })
  })

  it('offers nothing on a dispenser that is not open yet', () => {
    const [row] = mempoolRows([{ kind: 'dispenser', event: 'OPEN_DISPENSER', tx_hash: 'a', asset: 'CARD' } as MempoolEntry])
    expect(row.trade).toBeUndefined()
  })
})
