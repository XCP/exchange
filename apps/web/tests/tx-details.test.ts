import { describe, expect, it } from 'vitest'
import type { FeedRow } from '@/lib/live-feed'
import { bundleOf, canTake, fillsOf, matchOf, type ChainMatch, type ChainTx } from '@/lib/tx-details'

const row = (over: Partial<FeedRow>) => ({ key: 'k', txHash: 'mine', asset: 'CARD', source: 'taker', timestamp: 10, offer: false, pending: false, ...over }) as FeedRow
const match = (over: Partial<ChainMatch>): ChainMatch => ({
  tx0_hash: 'mine', tx1_hash: 'theirs', tx0_address: 'maker', tx1_address: 'taker', forward_asset: 'CARD', forward_quantity_normalized: '2',
  backward_asset: 'XCP', backward_quantity_normalized: '9', block_time: 10, status: 'completed', ...over,
})
const tx = (events: ChainTx['events']): ChainTx => ({ source: 's', destination: null, btc_amount: 1, block_index: 1, block_time: 10, fee: 1, events })

describe('bundleOf', () => {
  it('adds up what one payment bought, an asset at a time', () => {
    const sold = (asset: string, n: string, longname: string | null = null) => ({ event: 'DISPENSE', params: { asset, dispense_quantity_normalized: n, asset_info: { asset_longname: longname } } })
    expect(bundleOf(tx([sold('XCP', '3.00000000'), { event: 'DISPENSER_UPDATE', params: { asset: 'XCP' } }, sold('A1', '1', 'CARD.gold'), sold('XCP', '2')]))).toEqual([
      { asset: 'XCP', label: 'XCP', amount: 5 },
      { asset: 'A1', label: 'CARD.gold', amount: 1 },
    ])
    expect(bundleOf(undefined)).toEqual([])
  })
})

describe('matchOf', () => {
  it('finds the one a row stands for among an order\'s matches', () => {
    const right = match({ tx1_hash: 'right' })
    expect(matchOf(row({}), [match({ block_time: 9 }), right, match({ tx1_address: 'someone' })])).toBe(right)
  })

  it('names nobody when it could be either of two', () => {
    expect(matchOf(row({}), [match({ tx1_hash: 'a' }), match({ tx1_hash: 'b' })])).toBeUndefined()
  })
})

describe('fillsOf', () => {
  it('lists other people\'s orders and the pool, newest first, in the asset itself', () => {
    const pool = { event: 'POOL_MATCH', params: { forward_asset: 'XCP', forward_quantity_normalized: '4', backward_asset: 'CARD', backward_quantity_normalized: '1.5', block_time: 12 } }
    const fills = fillsOf(row({}), [match({}), match({ tx0_hash: 'older', tx1_hash: 'mine', block_time: 11 }), match({ status: 'expired' })], tx([pool]))
    expect(fills.map((f) => [f.who, f.amount, f.time])).toEqual([[null, 1.5, 12], ['maker', 2, 11], ['taker', 2, 10]])
  })
})

describe('canTake', () => {
  it('is only for an offer nobody else is about to take', () => {
    expect(canTake(row({ offer: true }))).toBe(true)
    expect(canTake(row({ offer: true, pending: true }), 'list')).toBe(true)
    expect(canTake(row({ offer: true, pending: true }), 'match')).toBe(false)
    expect(canTake(row({ offer: false }))).toBe(false)
  })
})
