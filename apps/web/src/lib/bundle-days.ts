export interface Span { from: number; to: number; volume: number }

/** Shares a run of days out over at most `most` bars of equal length, the newest one full rather than the oldest. */
export function bundle(days: { timestamp: number; volume: number }[], most: number): Span[] {
  const size = Math.max(1, Math.ceil(days.length / most))
  const spans: Span[] = []
  for (let end = days.length; end > 0; end -= size) {
    const part = days.slice(Math.max(0, end - size), end)
    spans.unshift({ from: part[0].timestamp, to: part.at(-1)!.timestamp, volume: part.reduce((sum, d) => sum + d.volume, 0) })
  }
  return spans
}
