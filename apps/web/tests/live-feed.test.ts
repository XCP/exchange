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

  it('separates a new dispenser from a change to one', () => {
    const rows = mempoolRows([entry({ kind: 'dispenser', event: 'OPEN_DISPENSER', asset: 'XCP', timestamp: 2 }), entry({ tx_hash: 'b', kind: 'dispenser', event: 'DISPENSER_UPDATE', asset: 'XCP' })])
    expect(rows.map((r) => r.verb)).toEqual(['Sell', 'Update'])
  })
})
