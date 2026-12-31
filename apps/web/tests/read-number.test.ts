import { describe, expect, it } from 'vitest'
import { readMoney, readPrice, readQuantity, splitZeros } from '@/lib/read-number'

const price = (n: number | string, quote: string) => { const p = readPrice(n, quote, 'en-US'); return `${p.number} ${p.unit}` }
const usd = (n: number | null) => readMoney(n, 'USD', 1, 'en-US')

describe('reading numbers', () => {
  it('prices everything to the eighth decimal and no further', () => {
    expect(price('0.0000565', 'BTC')).toBe('0.00005650 BTC')
    expect(price('0.0000092934', 'XCP')).toBe('0.00000929 XCP')
    expect(price(1, 'XCP')).toBe('1.00000000 XCP')
    expect(price(6565, 'XCP')).toBe('6,565.00000000 XCP')
    expect(price('0.000000003', 'XCP')).toBe('<0.00000001 XCP')
  })

  it('prices bitcoin in whole sats when asked to, and nothing else', () => {
    expect(readPrice('0.0000565', 'BTC', 'en-US', true)).toEqual({ number: '5,650', unit: 'sats' })
    expect(readPrice('0.000000003', 'BTC', 'en-US', true)).toEqual({ number: '<1', unit: 'sats' })
    expect(readPrice(1, 'XCP', 'en-US', true)).toEqual({ number: '1.00000000', unit: 'XCP' })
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
    expect(splitZeros('0.00006100')).toEqual(['0.0000', '6100', ''])
    expect(splitZeros('0.00100000')).toEqual(['0.00', '100000', ''])
    expect(splitZeros('1.00000000')).toEqual(['', '1', '.00000000'])
    expect(splitZeros('10.50000000')).toEqual(['', '10.5', '0000000'])
    expect(splitZeros('0,00000929')).toEqual(['0,00000', '929', ''])
    expect(splitZeros('5,650')).toEqual(['', '5,650', ''])
    expect(splitZeros('<0.00000001')).toEqual(['', '<0.00000001', ''])
  })

  it('says so when a number is missing', () => {
    expect(readQuantity(null, 'en-US')).toBe('–')
    expect(usd(null)).toBe('–')
    expect(price(100_000, 'PEPECASH')).toBe('100,000 PEPECASH')
    expect(price('12.5', 'PEPECASH')).toBe('12.5 PEPECASH')
    expect(splitZeros('100,000').join('')).toBe('100,000')
    expect(splitZeros('100,000')[1]).toBe('100,000')
    expect(readPrice(undefined, 'XCP', 'en-US')).toEqual({ number: '–', unit: '' })
  })
})
