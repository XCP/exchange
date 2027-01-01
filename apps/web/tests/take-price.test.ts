import { describe, expect, it } from 'vitest'
import { levels, onOffer, priceToTake } from '@/lib/take-price'
import type { Order } from '@/types/trading'

/** Someone selling whole cards for XCP. */
const ask = (amount: number, total: number, left = amount) => ({
  status: 'open', give_asset: 'CARD', get_asset: 'XCP', give_quantity: amount, get_quantity: total * 1e8,
  give_remaining: left, get_remaining: (total * 1e8 * left) / amount,
  give_asset_info: { divisible: false }, get_asset_info: { divisible: true },
}) as unknown as Order
/** Someone paying XCP for whole cards. */
const bid = (amount: number, total: number) => ({
  status: 'open', give_asset: 'XCP', get_asset: 'CARD', give_quantity: total * 1e8, get_quantity: amount,
  give_remaining: total * 1e8, get_remaining: amount,
  give_asset_info: { divisible: true }, get_asset_info: { divisible: false },
}) as unknown as Order

describe('the price that takes what is open', () => {
  it('rounds toward the maker, so it never misses by a hair', () => {
    expect(levels([ask(3, 10)], 'buy')[0].price.toFixed()).toBe('3.33333334')
    expect(levels([bid(3, 20)], 'sell')[0].price.toFixed()).toBe('6.66666666')
  })
  it('follows the amount, or the money, up through the sellers', () => {
    const book = levels([ask(5, 262.5), ask(2, 100)], 'buy')
    expect(priceToTake(book, 'buy', { amount: 2 })!.toFixed()).toBe('50')
    expect(priceToTake(book, 'buy', { amount: 3 })!.toFixed()).toBe('52.5')
    expect(priceToTake(book, 'buy', { total: 100 })!.toFixed()).toBe('50')
    expect(priceToTake(book, 'buy', { total: 200 })!.toFixed()).toBe('52.5')
  })
  it('does not chase a seller asking far more', () => {
    const book = levels([ask(1, 50), ask(1, 5000)], 'buy')
    expect(priceToTake(book, 'buy', { amount: 2 })!.toFixed()).toBe('50')
    expect(onOffer(book, 'buy', 50).toFixed()).toBe('1')
  })
  it('goes down through the buyers when selling, and no further than close', () => {
    const book = levels([bid(1, 9.5), bid(1, 10), bid(1, 1)], 'sell')
    expect(priceToTake(book, 'sell', { amount: 1 })!.toFixed()).toBe('10')
    expect(priceToTake(book, 'sell', { amount: 3 })!.toFixed()).toBe('9.5')
    expect(onOffer(book, 'sell', 9.5).toFixed()).toBe('2')
  })
  it('counts only what an order has left, and says nothing for an empty book', () => {
    expect(onOffer(levels([ask(10, 100, 4)], 'buy'), 'buy', 10).toFixed()).toBe('4')
    expect(priceToTake([], 'buy', { amount: 1 })).toBeNull()
  })
})
