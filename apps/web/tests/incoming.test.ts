import { describe, expect, it } from 'vitest'
import { incoming } from '@/lib/incoming'
import type { FeedRow } from '@/lib/live-feed'
import type { TradePlan } from '@/lib/trade-plan'

const USD = { XCP: 3, BTC: 50_000 }
const swap: TradePlan = { kind: 'swap', give: 'XCP', giveLabel: 'XCP', get: 'CARD', getLabel: 'CARD' }
const take: TradePlan = { kind: 'order', side: 'buy', asset: 'CARD', label: 'CARD', quote: 'XCP', quoteLabel: 'XCP', price: '1', amount: '1' }
const row = (key: string, tone: 'buy' | 'sell', price: number, amount = 1, more: Partial<FeedRow> = {}): FeedRow => ({
  key, txHash: key, kind: 'order', tone, amount, paid: { amount: price * amount, asset: 'XCP' }, verb: '', asset: 'CARD', label: 'CARD', source: null, timestamp: 100, pending: false, offer: true, trade: take, ...more,
})
const wait = (key: string, tone: 'buy' | 'sell', price: number, amount = 1, more: Partial<FeedRow> = {}) => row(key, tone, price, amount, { pending: true, trade: swap, take, ...more })
const dispenser = (amount: number) => row('d', 'sell', 0.001, amount, { kind: 'dispenser', source: 'seller', paid: { amount: 0.001 * amount, asset: 'BTC' } })
const payment = (amount: number, more: Partial<FeedRow> = {}) => row('p', 'buy', 1, amount, { kind: 'dispense', pending: true, offer: false, source: 'seller', drains: 'd', ...more })
const empty = { ask: null, bid: null, orders: [], pool: null }

describe('incoming', () => {
  it('brings the first offer of an asset nobody was selling', () => {
    const soon = incoming('CARD', [wait('a', 'sell', 125), wait('b', 'sell', 90), wait('c', 'sell', 10, 1, { asset: 'OTHER' })], empty, USD)
    expect(soon.ask?.key).toBe('b')
    expect(soon.ask?.trade).toEqual(take)
    expect(soon.bid).toBeNull()
  })

  it('mentions a waiting offer only when it beats the best there is', () => {
    const ask = row('ask', 'sell', 50)
    expect(incoming('CARD', [wait('a', 'sell', 60)], { ...empty, ask, orders: [ask] }, USD).ask).toBeNull()
    expect(incoming('CARD', [wait('a', 'sell', 40)], { ...empty, ask, orders: [ask] }, USD).ask?.key).toBe('a')
    const bid = row('bid', 'buy', 20)
    expect(incoming('CARD', [wait('a', 'buy', 30)], { ...empty, bid, orders: [bid] }, USD).bid?.key).toBe('a')
  })

  it('sees the best order being taken, in part or whole', () => {
    const ask = row('ask', 'sell', 50, 4)
    const book = { ...empty, ask, orders: [ask] }
    expect(incoming('CARD', [wait('a', 'buy', 49)], book, USD).takingAsk).toBeNull()
    expect(incoming('CARD', [wait('a', 'buy', 50)], book, USD).takingAsk).toMatchObject({ count: 1, claimed: 1, all: false })
    const whole = incoming('CARD', [wait('a', 'buy', 55, 4)], book, USD)
    expect(whole.takingAsk).toMatchObject({ claimed: 4, all: true })
    expect(whole.deal?.maker).toBe(ask)
    // It is about to trade, so it is not also a new bid.
    expect(whole.bid).toBeNull()
  })

  it('sees payments on their way to the best dispenser', () => {
    const ask = dispenser(3)
    expect(incoming('CARD', [payment(1)], { ...empty, ask }, USD).takingAsk).toMatchObject({ claimed: 1, all: false })
    expect(incoming('CARD', [payment(3)], { ...empty, ask }, USD).takingAsk).toMatchObject({ all: true })
    expect(incoming('CARD', [payment(3, { drains: 'x', source: 'someone else' })], { ...empty, ask }, USD).takingAsk).toBeNull()
  })

  it('does not guess how much goes when the payment reported is for another of the seller\'s cards', () => {
    expect(incoming('CARD', [payment(9, { drains: 'x', asset: 'OTHER' })], { ...empty, ask: dispenser(3) }, USD).takingAsk).toMatchObject({ claimed: null, all: false })
  })

  it('counts trades heading for the pool, whose next price is not known', () => {
    const pool = { asset_reserve: 1_000_000, counter_reserve: 1_000_000 }
    const ask = row('pool:CARD:sell', 'sell', 1.005, 10, { kind: undefined, txHash: '', trade: swap })
    const soon = incoming('CARD', [wait('a', 'buy', 1.1, 100), wait('b', 'buy', 0.5, 100)], { ...empty, ask, pool }, USD)
    expect(soon.takingAsk).toMatchObject({ count: 1, all: false })
    expect(soon.deal).toBeNull()
  })
})
