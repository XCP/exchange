const MINUTE = 60
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** Averages, which is all a one-figure age needs. */
const MONTH = 30.44 * DAY
const YEAR = 365.25 * DAY

/** How long ago, in one figure. Months are "mo", because "m" is minutes. */
export function age(ts: number | null, now: number): string {
  if (!ts || !now) return ''
  const s = Math.max(0, Math.floor(now - ts))
  if (s < MINUTE) return `${s}s`
  if (s < HOUR) return `${Math.floor(s / MINUTE)}m`
  if (s < DAY) return `${Math.floor(s / HOUR)}h`
  if (s < 2 * MONTH) return `${Math.floor(s / DAY)}d`
  if (s < YEAR) return `${Math.floor(s / MONTH)}mo`
  return `${Math.floor(s / YEAR)}y`
}
