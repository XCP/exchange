import { describe, expect, it } from 'vitest'
import { volumeBars, volumeBefore } from '@/lib/volume-bars'

const at = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000
const now = at('2026-12-31') + 3600
const day = (d: string, volume: number, count = 1) => ({ timestamp: at(d), volume, count })

describe('volume by period', () => {
  it('keeps the days nothing traded', () => {
    const bars = volumeBars([day('2026-12-02', 5), day('2026-12-31', 7)], '30d', now)
    expect(bars).toHaveLength(30)
    expect([bars[0].volume, bars[1].volume, bars[29].volume]).toEqual([5, 0, 7])
    expect(bars[29].open).toBe(true)
  })

  it('makes every week of a year seven days long, ending today', () => {
    const bars = volumeBars([day('2026-12-24', 1), day('2026-12-25', 2), day('2026-12-31', 4)], '1y', now)
    expect(bars).toHaveLength(52)
    expect([bars[50].volume, bars[51].volume, bars[51].count]).toEqual([1, 6, 2])
    expect(bars[51].open).toBe(false)
  })

  it('adds all of it up by quarter, losing nothing', () => {
    const bars = volumeBars([day('2014-01-14', 1), day('2014-04-01', 2), day('2026-10-01', 3)], 'all', now)
    expect(bars).toHaveLength(52)
    expect([bars[0].volume, bars[1].volume, bars[51].volume]).toEqual([1, 2, 3])
    expect(bars.reduce((sum, b) => sum + b.volume, 0)).toBe(6)
  })

  it('leaves out a day from before the span, and has nothing to draw without days', () => {
    expect(volumeBars([day('2026-11-30', 9), day('2026-12-31', 1)], '30d', now).reduce((s, b) => s + b.volume, 0)).toBe(1)
    expect(volumeBars([], 'all', now)).toEqual([])
  })

  it('compares with the same length of time just before, and not with a shorter one', () => {
    const days = [day('2026-10-01', 1), day('2026-11-02', 10), day('2026-12-01', 20, 3), day('2026-12-02', 40)]
    expect(volumeBefore(days, '30d', now)).toEqual({ volume: 30, count: 4 })
    expect(volumeBefore(days, '1y', now)).toBeNull()
    expect(volumeBefore(days, 'all', now)).toBeNull()
  })
})
