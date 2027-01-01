import { expect, it } from 'vitest'
import { knownAddress } from '@/utils/known-addresses'

it('tells an exchange or a burn address from anyone else', () => {
  expect(knownAddress('1XCPdWb6kk7PGfvbdRbRuNh51aPc4vqC7')).toEqual({ kind: 'exchange', name: 'Poloniex' })
  expect(knownAddress('1JqWD56A6uE6xawtKVqYNfm48YAu8VPxKx')).toEqual({ kind: 'exchange', name: 'Zaif' })
  expect(knownAddress('1BurnPepexxxxxxxxxxxxxxxxxxxAK33R')).toEqual({ kind: 'burn' })
  expect(knownAddress('1MfKfw7in5KaGbhFY55SbGrLVyEka2Lf6e')).toBeNull()
})
