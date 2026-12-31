import { expect, it } from 'vitest'
import { priceTitle } from '@/lib/price-title'

it('puts the price in the title, and leaves it out when unknown', () => {
  expect(priceTitle('XCP', 2.8)).toBe('XCP price today: $2.80')
  expect(priceTitle('BTC', 51072.6)).toBe('BTC price today: $51,073')
  expect(priceTitle('RATIO', 5647.9)).toBe('XCP to BTC price today: 5,648 sats')
  expect(priceTitle('XCP', null)).toBe('XCP price today')
})
