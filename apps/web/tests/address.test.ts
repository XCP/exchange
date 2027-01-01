import { describe, expect, it } from 'vitest'
import { isAddress, readAddress } from '@/lib/address'

describe('an address typed or pasted', () => {
  it('knows every kind in use', () => {
    for (const a of ['1D1RiWbmikELv1P2hfWKguWuQMZ1Siws5g', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', 'bc1qn7n09udje9hf33py72tc28606ur44luxzhwmw0']) expect(isAddress(a)).toBe(true)
  })
  it('takes it out of a payment link, spaces and capitals', () => {
    expect(readAddress(' bitcoin:BC1QN7N09UDJE9HF33PY72TC28606UR44LUXZHWMW0?amount=1 ')).toBe('bc1qn7n09udje9hf33py72tc28606ur44luxzhwmw0')
    expect(readAddress('1D1RiWbmikELv1P2hfWKguWuQMZ1Siws5g')).toBe('1D1RiWbmikELv1P2hfWKguWuQMZ1Siws5g')
  })
  it('is not fooled by asset names', () => {
    for (const a of ['RAREPEPE', 'A12345678901234567890', '', 'bc1', '../x']) expect(isAddress(a)).toBe(false)
  })
})
