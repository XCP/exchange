import { describe, expect, it } from 'vitest'
import type { LatestDispenser } from '@/lib/hooks/useDispensersLatest'
import type { LatestOrder } from '@/lib/hooks/useLatestOrders'
import { newestInSet } from '@/lib/newest-in-set'

const order = (asset: string, block_time: number, price: number, over: Partial<LatestOrder> = {}) => ({
  tx_hash: `${asset}${block_time}`, pair: `${asset}_XCP`, base_asset: asset, quote_asset: 'XCP', side: 'ask', price, amount: 1, remaining: 1,
  give_quantity: 1, get_quantity: price, status: 'open', expire_index: 200, block_time, ...over,
}) as LatestOrder
const dispenser = (asset: string, block_time: number, price: number) => ({ tx_hash: `d${asset}`, asset, asset_longname: null, source: 's', price, give_remaining: 2, escrow_quantity: 2, block_time }) as LatestDispenser

describe('newestInSet', () => {
  it('lists each card once, at its latest price, newest first', () => {
    const listed = newestInSet([order('A', 5, 10), order('A', 9, 12), order('B', 7, 3)], [dispenser('C', 8, 0.01)], 100, { XCP: 3, BTC: 50_000 })
    expect(listed.map((l) => [l.asset, l.each, l.unit, l.usd])).toEqual([['A', 12, 'XCP', 36], ['C', 0.01, 'BTC', 500], ['B', 3, 'XCP', 9]])
  })

  it('leaves out offers to buy, jokes, and what this site cannot take', () => {
    const listed = newestInSet([
      order('BID', 1, 5, { side: 'bid' }), order('JOKE', 2, 9e9), order('INBTC', 3, 1, { quote_asset: 'BTC' }), order('OVER', 4, 1, { expire_index: 50 }),
    ], [], 100, { XCP: 3, BTC: 50_000 })
    expect(listed).toEqual([])
  })
})
