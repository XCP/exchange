import { describe, expect, it } from 'vitest'
import { repeatTrade, takeOrder } from '@/lib/trade-plan'

describe('takeOrder', () => {
  it('takes the other side at the same price', () => {
    expect(takeOrder({ side: 'sell', asset: 'CARD', quote: 'XCP', amount: 21, total: 42 }, 19))
      .toMatchObject({ side: 'buy', asset: 'CARD', quote: 'XCP', price: '2', amount: '19' })
    expect(takeOrder({ side: 'buy', asset: 'CARD', quote: 'XCP', amount: 4, total: 4 })).toMatchObject({ side: 'sell', price: '1', amount: '4' })
  })

  it('rounds toward the maker, so the order fills rather than resting beside it', () => {
    const maker = { asset: 'CARD', quote: 'XCP', amount: 3, total: 10 }
    expect(takeOrder({ ...maker, side: 'sell' })).toMatchObject({ price: '3.33333334' })
    expect(takeOrder({ ...maker, side: 'buy' })).toMatchObject({ price: '3.33333333' })
  })

  it('leaves out orders this site cannot finish', () => {
    expect(takeOrder({ side: 'sell', asset: 'XCP', quote: 'BTC', amount: 1, total: 1 })).toBeUndefined()
    expect(takeOrder({ side: 'sell', asset: 'CARD', quote: 'XCP', amount: 0, total: 1 })).toBeUndefined()
  })
})

describe('repeatTrade', () => {
  it('keeps the pair and its direction', () => {
    expect(repeatTrade({ side: 'buy', asset: 'CARD', quote: 'XCP' })).toMatchObject({ kind: 'swap', give: 'XCP', get: 'CARD' })
    expect(repeatTrade({ side: 'sell', asset: 'CARD', quote: 'XCP' })).toMatchObject({ kind: 'swap', give: 'CARD', get: 'XCP' })
  })

  it('buys from a dispenser when the money was bitcoin', () => {
    expect(repeatTrade({ side: 'buy', asset: 'XCP', quote: 'BTC' })).toMatchObject({ kind: 'buy', asset: 'XCP' })
    expect(repeatTrade({ side: 'sell', asset: 'XCP', quote: 'BTC' })).toBeUndefined()
  })
})
