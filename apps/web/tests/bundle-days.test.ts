import { expect, it } from 'vitest'
import { bundle } from '@/lib/bundle-days'

it('shares days out over the bars, losing none and keeping the newest bar full', () => {
  const days = Array.from({ length: 10 }, (_, i) => ({ timestamp: i, volume: 1 }))
  expect(bundle(days, 4)).toEqual([{ from: 0, to: 0, volume: 1 }, { from: 1, to: 3, volume: 3 }, { from: 4, to: 6, volume: 3 }, { from: 7, to: 9, volume: 3 }])
  expect(bundle([], 4)).toEqual([])
})
