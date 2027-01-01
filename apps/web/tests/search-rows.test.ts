import { describe, expect, it } from 'vitest'
import { searchRows } from '@/lib/search-rows'

const pair = (base: string, quote: string, last_price: number | null) => ({ pair: `${base}_${quote}`, base_asset: base, quote_asset: quote, base_asset_longname: null, last_price, volume_24h: 0, trade_count_24h: 0 })
const pool = (a: string, b: string) => ({ lp_asset: `A${a}${b}`, pair: `${a}_${b}`, asset_a: a, asset_b: b, reserve_a: 1, reserve_b: 1, match_count: 1 })
const asset = (name: string) => ({ asset: name, asset_longname: null, supply_normalized: 1, locked: 1, first_issuance_block_time: null })

describe('searchRows', () => {
  it('lists an asset once, however many ways it trades', () => {
    const rows = searchRows({
      pairs: [pair('RARECORN', 'BITCORN', 5), pair('RARECORN', 'BTC', 9), pair('RARECORN', 'XCP', 2)],
      dispensers: [{ asset: 'RARECORN', asset_longname: null, last_dispense_price: null, cheapest_price: 1, volume_24h: 0, active_dispensers: 3 }],
      pools: [pool('RARECORN', 'XCP')],
      assets: [asset('RARECORN')],
    }, 'rarecorn')
    expect(rows).toEqual([{ asset: 'RARECORN', name: 'RARECORN', note: '3 dispensers, pool', last: { price: 2, unit: 'XCP' } }])
  })

  it('puts the exact name first, then names that start with it', () => {
    const rows = searchRows({ pairs: [], dispensers: [], pools: [], assets: [asset('MYSTAR'), asset('STARMONEY'), asset('STAR')] }, 'star')
    expect(rows.map((r) => r.name)).toEqual(['STAR', 'STARMONEY', 'MYSTAR'])
  })
})
