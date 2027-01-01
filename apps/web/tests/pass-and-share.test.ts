import { describe, expect, it, vi } from 'vitest'
import { accessOf } from '@/lib/hooks/useFullHistory'
import { buildAssetMetadata, floorOf, headline, latestSale } from '@/lib/metadata'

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
    expect(buildAssetMetadata('A', { floor: floorOf(57, null, prices), supply: '109' })).toMatchObject({ title: 'A · 57 XCP', description: 'Floor price $153.90 · Supply 109' })
    expect(buildAssetMetadata('A', { last: { amount: 35, unit: 'XCP', time: 1647903726 }, supply: '16' })).toMatchObject({ title: 'A', description: 'Last sale 35 XCP, Mar 2022 · Supply 16' })
    expect(buildAssetMetadata('A')).toMatchObject({ description: 'Buy and sell A on Bitcoin.' })
  })
  it('has something to say of one nobody is selling', () => {
    const last = latestSale({ amount: 5, unit: 'XCP', time: 100 }, { amount: 16, unit: 'BTC', time: 1643568707 })
    const mint = { price: 0.5, minted: 2, cap: 100 }
    const rest = { supply: '1000', issued: 1798675200 }
    expect(headline('A', { floor: floorOf(1, null, null), mint, last, ...rest })?.label).toBe('Floor price')
    expect(headline('A', { mint, last, ...rest })).toMatchObject({ label: 'Minting now', figure: '0.5 XCP', note: '2 of 100 minted' })
    expect(headline('A', { mint: { price: 0, minted: null, cap: null } })).toMatchObject({ label: 'Minting now', figure: 'Free', note: null })
    expect(headline('A', { last, ...rest })).toMatchObject({ label: 'Last sale', figure: '16 BTC', note: 'Jan 2022' })
    expect(headline('A', rest)).toMatchObject({ label: 'Supply', figure: '1,000', note: 'Issued Dec 2026' })
    expect(headline('A', { supply: '0' })).toBeNull()
    expect(buildAssetMetadata('A', rest)).toMatchObject({ description: 'Supply 1,000 · Issued Dec 2026' })
    expect(buildAssetMetadata('A', { mint, ...rest })).toMatchObject({ title: 'A · Minting now', description: '0.5 XCP · 2 of 100 minted' })
    expect(buildAssetMetadata('XCP', { floor: floorOf(null, 0.000055, prices) })).toMatchObject({ title: 'XCP · $2.70', description: '0.000055 BTC' })
  })
  it('leads with the strongest thing that is true', () => {
    const traded = { amount: 36.537, unit: 'BTC' as const, usd: 1_790_000, sales: 838 }
    const coin = { supply: '995266725.97', rate: 0.0021, floor: floorOf(0.00078, null, prices), traded }
    expect(buildAssetMetadata('CASH', coin)).toMatchObject({ title: 'CASH · $2.1M market cap', description: '$0.0021 each · 36.5 BTC traded' })
    // A few cards at a high floor are not worth the floor times all of them.
    expect(headline('CARD', { supply: '298', rate: 221_000, floor: floorOf(null, 4.5, prices), traded })).toMatchObject({ kind: 'floor', figure: '4.5 BTC' })
    // A floor of pennies, under a great deal of trading.
    expect(buildAssetMetadata('CARD', { supply: '1006', floor: floorOf(0.5, null, prices), traded })).toMatchObject({ title: 'CARD · 36.5 BTC traded', description: '838 sales · Floor price 0.5 XCP · Supply 1,006' })
    expect(headline('CARD', { floor: floorOf(0.5, null, prices), traded: { ...traded, usd: 20 } })?.kind).toBe('floor')
    expect(headline('CARD', { last: { amount: 16, unit: 'BTC', time: 1 }, traded: { ...traded, amount: 31 } })?.kind).toBe('last')
    expect(headline('TINY', { ...coin, traded: null, supply: '200000' })?.kind).toBe('floor')
  })
})
