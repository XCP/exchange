import { describe, expect, it } from 'vitest'
import { properName } from '@/lib/proper-name'

const info = (asset_longname: string | null) => JSON.stringify({ result: { asset_longname } })

describe('properName', () => {
  it('puts a plain name in capitals', () => expect(properName('pepecash', null)).toBe('PEPECASH'))
  it('takes a subasset’s own capitals', () => expect(properName('pep.shaolin', info('PEP.SHAOLIN'))).toBe('PEP.SHAOLIN'))
  it('keeps mixed capitals that are right', () => expect(properName('PEP.Shaolin', info('PEP.Shaolin'))).toBe('PEP.Shaolin'))
  it('never goes to another asset', () => expect(properName('PEP.one', info('PEP.TWO'))).toBe('PEP.one'))
  it('stays put when nothing is known', () => {
    expect(properName('PEP.one', null)).toBe('PEP.one')
    expect(properName('PEP.one', 'not json')).toBe('PEP.one')
    expect(properName('PEP.one', info(null))).toBe('PEP.one')
  })
})
