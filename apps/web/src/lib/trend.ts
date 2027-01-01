const DAY = 86_400
/** Fewer days than this is a handful of sales, not a trend. */
const FEWEST = 15
const POINTS = 60

interface Point { time: number; value: number }

/** The middle value. Halfway between two is by multiples, like the charts. */
function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const half = sorted.length >> 1
  return sorted.length % 2 ? sorted[half] : Math.sqrt(sorted[half - 1] * sorted[half])
}

function group(points: readonly Point[], of: (point: Point) => number): Point[][] {
  const groups = new Map<number, Point[]>()
  for (const point of points) {
    const key = of(point)
    const found = groups.get(key)
    if (found) found.push(point)
    else groups.set(key, [point])
  }
  return [...groups.values()]
}

/**
 * The usual level over time: the middle of five neighbouring days, so one odd
 * sale does not bend it and twenty bought at once count as one day. Empty when
 * there are too few days. Points must be in order of time.
 */
export function trend(points: readonly Point[]): Point[] {
  const days = group(points, (p) => Math.floor(p.time / DAY)).map((day) => ({ time: day[0].time, value: middle(day.map((p) => p.value)) }))
  if (days.length < FEWEST) return []
  const smooth = days.map((day, i) => ({ time: day.time, value: middle(days.slice(Math.max(0, i - 2), i + 3).map((d) => d.value)) }))
  // Busy weeks would draw a scribble, so one point for each sixtieth of the span.
  const from = smooth[0].time
  const step = (smooth[smooth.length - 1].time - from) / POINTS
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length
  return group(smooth, (p) => Math.floor((p.time - from) / step)).map((bin) => ({ time: mean(bin.map((p) => p.time)), value: Math.exp(mean(bin.map((p) => Math.log(p.value)))) }))
}
