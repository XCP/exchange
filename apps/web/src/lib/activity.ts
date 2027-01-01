/** One day of an asset, as /asset/:name/activity counts it. Days with nothing are left out. */
export interface ActivityDay { day: string; trades: number; dispenses: number; orders_placed: number; dispensers_created: number; sends: number }

export interface Busy { key: string; time: number; count: number }

const DAY = 86_400
/** More dots than this and they run together. */
const MOST = 200

const month = (t: number) => { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000 }
const SPANS = { day: (t: number) => t, week: (t: number) => t - (t % (7 * DAY)), month } as const
export type Span = keyof typeof SPANS

/** Everything that happened to an asset, added up by day, or by week or month where there would be too many days to tell apart. A week or month still going on is left out: its first days would look like a collapse. */
export function activity(days: ActivityDay[], since: number, now: number): { span: Span; points: Busy[] } {
  const each = days
    .map((d) => ({ time: Date.parse(d.day) / 1000, count: d.trades + d.dispenses + d.orders_placed + d.dispensers_created + d.sends }))
    .filter((d) => d.count > 0 && d.time >= since)
  const by = (span: Span) => {
    const sums = new Map<number, number>()
    const unfinished = span === 'day' ? Infinity : SPANS[span](now)
    for (const d of each) if (d.time < unfinished) sums.set(SPANS[span](d.time), (sums.get(SPANS[span](d.time)) ?? 0) + d.count)
    return { span, points: [...sums].map(([time, count]) => ({ key: `${time}`, time, count })).sort((a, b) => a.time - b.time) }
  }
  const [daily, weekly] = [by('day'), by('week')]
  return daily.points.length <= MOST ? daily : weekly.points.length <= MOST ? weekly : by('month')
}
