import { describe, expect, it } from 'vitest'
import { outcomeOf, type SentOrder, type SentTx, type Trade } from '@/lib/receipt'

const trade = (over: Partial<Trade> = {}): Trade => ({ kind: 'buy', through: 'dispenser', asset: 'CARD', label: 'CARD', amount: 2, money: { amount: 0.001, label: 'BTC' }, ...over })
const tx = (over: Partial<SentTx> = {}): SentTx => ({ source: 's', destination: null, btc_amount: 100_000, block_index: 1, block_time: 1, fee: 1, confirmed: true, valid: true, events: [], ...over })
const order = (status: string, [give, giveLeft, get, getLeft]: number[]): SentOrder => ({
  status, give_quantity_normalized: String(give), give_remaining_normalized: String(giveLeft), get_quantity_normalized: String(get), get_remaining_normalized: String(getLeft),
})
const sale = (asset: string, n: string) => ({ event: 'DISPENSE', params: { asset, dispense_quantity_normalized: n } })

describe('outcomeOf', () => {
  it('waits until the chain has both confirmed it and read it', () => {
    for (const t of [undefined, null, tx({ confirmed: false, valid: null }), tx({ valid: null })]) expect(outcomeOf(trade(), t, null).state).toBe('waiting')
  })

  it('counts what a payment really bought', () => {
    expect(outcomeOf(trade(), tx({ events: [sale('CARD', '1'), sale('OTHER', '9'), sale('CARD', '2')] }), null)).toEqual({ state: 'done', amount: 3, paid: 0.001 })
  })

  it('never calls a payment that bought nothing done', () => {
    expect(outcomeOf(trade(), tx({ valid: false }), null).state).toBe('failed')
    expect(outcomeOf(trade(), tx({ events: [sale('OTHER', '1')] }), null).state).toBe('failed')
  })

  it('waits for the order itself before saying how it went', () => {
    const t = trade({ through: 'order' })
    expect(outcomeOf(t, tx(), null).state).toBe('waiting')
    expect(outcomeOf(t, tx(), order('open', [60, 60, 1, 1])).state).toBe('open')
    expect(outcomeOf(t, tx(), order('open', [60, 30, 2, 1]))).toEqual({ state: 'part', amount: 1, paid: 30, resting: true })
    expect(outcomeOf(t, tx(), order('expired', [60, 60, 1, 1])).state).toBe('failed')
  })

  it('reads a filled order from the side it was made on, better price included', () => {
    expect(outcomeOf(trade({ through: 'order' }), tx(), order('filled', [60, 5, 1, 0]))).toEqual({ state: 'done', amount: 1, paid: 55 })
    expect(outcomeOf(trade({ through: 'order', kind: 'sell' }), tx(), order('filled', [2, 0, 100, -4]))).toEqual({ state: 'done', amount: 2, paid: 104 })
  })

  it('knows a dispenser that opened is only up for sale', () => {
    expect(outcomeOf(trade({ through: 'listing', kind: 'sell' }), tx(), null).state).toBe('open')
    expect(outcomeOf(trade({ through: 'pool', kind: 'deposit' }), tx(), null).state).toBe('done')
  })
})
