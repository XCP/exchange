import { describe, expect, it } from 'vitest'
import { age } from '@/lib/age'

describe('age', () => {
  const now = 1_800_000_000
  const day = 86_400
  it.each([[45, '45s'], [300, '5m'], [7200, '2h'], [day * 59, '59d'], [day * 70, '2mo'], [day * 364, '11mo'], [day * 366, '1y'], [day * 1234, '3y']])(
    '%i seconds is %s', (s, said) => expect(age(now - s, now)).toBe(said))
  it('says nothing without a time', () => expect(age(null, now)).toBe(''))
})
