import { describe, expect, it, vi } from 'vitest'
import { accessOf } from '@/lib/hooks/useFullHistory'
import { buildAssetMetadata, floorOf } from '@/lib/metadata'

vi.mock('@/lib/wallet/wallet-context', () => ({ useWallet: vi.fn() }))

const known = { supply: '1000', failed: false, address: 'bc1qme', holding: 0, holdingFailed: false, bought: null }

describe('who gets the whole history', () => {
  it('everyone, until there is a pass to have', () => {
    expect(accessOf({ ...known, supply: '0' })).toBe('free')
    expect(accessOf({ ...known, supply: null, failed: true })).toBe('free')
  })
  it('holders, and nobody by mistake', () => {
    expect(accessOf({ ...known, holding: 1 })).toBe('holder')
    expect(accessOf(known)).toBe('none')
    expect(accessOf({ ...known, address: null, holding: null })).toBe('guest')
    expect(accessOf({ ...known, holding: null })).toBe('checking')
    expect(accessOf({ ...known, holding: null, holdingFailed: true })).toBe('unknown')
  })
  it('whoever just paid for one, with that wallet only', () => {
    expect(accessOf({ ...known, bought: 'bc1qme' })).toBe('holder')
    expect(accessOf({ ...known, bought: 'bc1qother' })).toBe('none')
  })
})

describe('what a shared asset says', () => {
  const prices = { xcp: 2.7, btc: 49_000 }
  it('takes the cheaper of an order and a dispenser', () => {
    expect(floorOf(57, 0.0001, prices)).toMatchObject({ amount: 0.0001, unit: 'BTC' })
    expect(floorOf(1, 0.01, prices)).toMatchObject({ amount: 1, unit: 'XCP' })
    expect(floorOf(1, 0.01, null)).toMatchObject({ unit: 'XCP' })
    expect(floorOf(null, 0, prices)).toBeNull()
  })
  it('leads with what one costs, or else what it went for', () => {
    expect(buildAssetMetadata('A', { floor: floorOf(57, null, prices), supply: '109' })).toMatchObject({ title: 'A · 57 XCP', description: 'Floor 57 XCP ($153.90) · Supply 109' })
    expect(buildAssetMetadata('A', { last: 35 })).toMatchObject({ title: 'A', description: 'Last sold for 35 XCP' })
    expect(buildAssetMetadata('A')).toMatchObject({ description: 'Buy and sell A on Bitcoin.' })
  })
})
