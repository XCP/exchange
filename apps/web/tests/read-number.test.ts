import { describe, expect, it } from 'vitest'
import { readMoney, readPrice, readQuantity, splitZeros } from '@/lib/read-number'

const price = (n: number | string, quote: string) => { const p = readPrice(n, quote, 'en-US'); return `${p.number} ${p.unit}` }
const usd = (n: number | null) => readMoney(n, 'USD', 1, 'en-US')

describe('reading numbers', () => {
  it('prices bitcoin in sats until a million of them', () => {
    expect(price('0.0000565', 'BTC')).toBe('5,650 sats')
    expect(price('0.000000084', 'BTC')).toBe('8.4 sats')
    expect(price('0.000003342', 'BTC')).toBe('334 sats')
    expect(price('0.00000000334187', 'BTC')).toBe('0.33 sats')
    expect(price('0.0024', 'BTC')).toBe('240,000 sats')
    expect(price('0.0202', 'BTC')).toBe('0.0202 BTC')
  })

  it('prints a tiny price in full, to the eighth decimal and no further', () => {
    expect(price('0.0000092934', 'XCP')).toBe('0.00000929 XCP')
    expect(price('0.00000001', 'XCP')).toBe('0.00000001 XCP')
    expect(price('0.000000003', 'XCP')).toBe('<0.00000001 XCP')
    expect(price(1, 'XCP')).toBe('1 XCP')
    expect(price('0.000211505', 'XCP')).toBe('0.0002115 XCP')
    expect(price(72.9, 'XCP')).toBe('72.9 XCP')
  })

  it('never shows more of something than there is', () => {
    expect(readQuantity('251536.99', 'en-US')).toBe('251,536')
    expect(readQuantity('69.59243007', 'en-US')).toBe('69.59')
    expect(readQuantity('1219999', 'en-US')).toBe('1.21M')
    expect(readQuantity(4, 'en-US')).toBe('4')
    expect(readQuantity('0.00000003', 'en-US')).toBe('0.00000003')
  })

  it('shows money in cents, then whole, then short', () => {
    expect(usd(2.9)).toBe('$2.90')
    expect(usd(1153.02)).toBe('$1,153')
    expect(usd(10_400_000)).toBe('$10.4M')
    expect(usd(0.004)).toBe('<$0.01')
    expect(usd(0)).toBe('$0.00')
  })

  it('keeps real digits for the price of one cheap thing', () => {
    expect(readMoney(0.004102, 'USD', 1, 'en-US', true)).toBe('$0.0041')
    expect(readMoney(2.9, 'USD', 1, 'en-US', true)).toBe('$2.90')
  })

  it('follows the reader\'s number format and currency', () => {
    expect(readPrice('0.0000092934', 'XCP', 'de-DE').number).toBe('0,00000929')
    expect(readMoney(10, 'JPY', 150, 'en-US')).toBe('¥1,500')
    expect(readMoney(0.001, 'JPY', 150, 'en-US')).toBe('<¥1')
  })

  it('separates placeholder zeros from the digits that matter', () => {
    expect(splitZeros('0.000009293')).toEqual(['0.00000', '9293'])
    expect(splitZeros('0,0002115')).toEqual(['0,000', '2115'])
    expect(splitZeros('0.3342')).toEqual(['', '0.3342'])
    expect(splitZeros('5,650')).toEqual(['', '5,650'])
  })

  it('says so when a number is missing', () => {
    expect(readQuantity(null, 'en-US')).toBe('–')
    expect(usd(null)).toBe('–')
    expect(readPrice(undefined, 'XCP', 'en-US')).toEqual({ number: '–', unit: '' })
  })
})
