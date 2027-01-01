export type Span = '30d' | '1y' | 'all'
export interface DayVolume { timestamp: number; volume: number; count: number }
export interface VolumeBar { start: number; volume: number; count: number; /** Still being added to. */ open: boolean }

const DAY = 86_400
const quarter = (t: number) => { const d = new Date(t * 1000); return d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3) }
const quarterStart = (q: number) => Date.UTC(Math.floor(q / 4), (q % 4) * 3, 1) / 1000

/** Days gathered into days, weeks or quarters, with the empty ones kept, so a quiet stretch looks like one. */
export function volumeBars(days: DayVolume[], span: Span, now: number): VolumeBar[] {
  if (!days.length || !now) return []
  const today = Math.floor(now / DAY) * DAY
  const size = span === '1y' ? 7 : 1
  const many = span === '1y' ? 52 : 30
  // Weeks end today rather than on a Sunday, so the last is as long as the rest.
  const first = span === 'all' ? quarter(days[0].timestamp) : today - (many * size - 1) * DAY
  const length = span === 'all' ? quarter(now) - first + 1 : many
  const bars = Array.from({ length }, (_, i): VolumeBar => ({ start: span === 'all' ? quarterStart(first + i) : first + i * size * DAY, volume: 0, count: 0, open: i === length - 1 && span !== '1y' }))
  for (const d of days) {
    const bar = bars[span === 'all' ? quarter(d.timestamp) - first : Math.floor((d.timestamp - first) / (size * DAY))]
    if (!bar) continue
    bar.volume += d.volume
    bar.count += d.count
  }
  return bars
}
