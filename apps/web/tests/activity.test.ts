import { describe, expect, it } from 'vitest'
import { activity, type ActivityDay } from '@/lib/activity'

const day = (d: string, over: Partial<ActivityDay> = {}): ActivityDay => ({ day: d, trades: 0, dispenses: 0, orders_placed: 0, dispensers_created: 0, sends: 0, ...over })
/** A run of days, one trade each. */
const run = (count: number) => Array.from({ length: count }, (_, i) => day(new Date(Date.UTC(2014, 0, 1 + i)).toISOString().slice(0, 10), { trades: 1 }))
const NOW = Date.UTC(2027, 0, 1, 12) / 1000

describe('activity', () => {
  it('adds everything up, day by day', () => {
    const { span, points } = activity([day('2026-12-02', { sends: 1 }), day('2026-12-01', { trades: 1, dispenses: 2, orders_placed: 3, dispensers_created: 4 }), day('2026-12-03')], 0, NOW)
    expect(span).toBe('day')
    expect(points.map((p) => p.count)).toEqual([10, 1])
  })
  it('goes by week, then month, as the days pile up, and loses none', () => {
    for (const [count, span] of [[200, 'day'], [900, 'week'], [4000, 'month']] as const) {
      const got = activity(run(count), 0, NOW)
      expect(got.span).toBe(span)
      expect(got.points.reduce((sum, p) => sum + p.count, 0)).toBe(count)
    }
  })
  it('leaves out what is older than asked', () => {
    expect(activity([day('2020-01-01', { sends: 9 }), day('2026-12-01', { sends: 1 })], Date.UTC(2026, 0, 1) / 1000, NOW).points).toHaveLength(1)
  })
  it('waits for a month to end, but shows today among days', () => {
    const first = day('2027-01-01', { sends: 3 })
    expect(activity([...run(4000), first], 0, NOW).points.at(-1)!.time).toBeLessThan(Date.UTC(2027, 0, 1) / 1000)
    expect(activity([...run(10), first], 0, NOW).points.at(-1)!.count).toBe(3)
  })
})
