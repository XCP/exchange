import BigNumber from 'bignumber.js'
import { localizeDisplay, type Currency, type NumberLocale } from '@/lib/display-format'

/**
 * How numbers read on the site. The rules, and why, are in docs/numbers.md.
 *
 * For reading only. Anything a person types, signs or copies stays exact and
 * goes through utils/numeric instead.
 */

type Value = string | number | BigNumber | null | undefined

export const MISSING = '–'

function shorten(value: BigNumber, digits: number, rounding: BigNumber.RoundingMode): string {
  for (const [power, suffix] of [[12, 'T'], [9, 'B'], [6, 'M']] as const) {
    if (value.abs().gte(new BigNumber(10).pow(power))) return value.shiftedBy(-power).toFixed(2, rounding) + suffix
  }
  if (value.abs().gte(1000)) return value.integerValue(rounding).toFormat()
  return value.sd(digits, rounding).toFixed()
}

/** How many: whole above a thousand, four digits below, never more than there is. */
export function readQuantity(value: Value, locale: NumberLocale): string {
  const n = new BigNumber(value ?? NaN)
  return n.isFinite() ? localizeDisplay(shorten(n, 4, BigNumber.ROUND_DOWN), locale) : MISSING
}

/**
 * What one costs, and in what: always to the eighth decimal, where XCP and BTC
 * both stop. Fixed decimals line up down a column, so a price's size shows in
 * where its digits sit. With sats switched on, BTC prices are whole sats.
 * Other tokens can come in whole units only, so theirs carry no padding.
 */
export function readPrice(value: Value, quote: string, locale: NumberLocale, inSats = false): { number: string; unit: string } {
  const n = new BigNumber(value ?? NaN)
  if (!n.isFinite()) return { number: MISSING, unit: '' }
  const sats = inSats && quote === 'BTC'
  const unit = sats ? 'sats' : quote
  const places = sats ? 0 : 8
  const shown = (sats ? n.shiftedBy(8) : n).decimalPlaces(places, BigNumber.ROUND_HALF_UP)
  const padded = quote === 'XCP' || quote === 'BTC'
  const text = shown.isZero() && !n.isZero()
    ? `<${localizeDisplay(new BigNumber(10).pow(-places).toFixed(), locale)}`
    : localizeDisplay(padded ? shown.toFormat(places) : shown.toFormat(), locale)
  return { number: text, unit }
}

/**
 * Worth, in the reader's currency: cents until a thousand, then whole. The
 * price of one unit (`each`) keeps two real digits below a cent, because there
 * the size of the number is the whole point.
 */
export function readMoney(usd: Value, currency: Currency, rate: number, locale: NumberLocale, each = false): string {
  const value = new BigNumber(usd ?? NaN).times(rate).toNumber()
  if (!Number.isFinite(value) || rate <= 0) return MISSING
  const show = (n: number, options: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency, ...options }).format(n)
  if (value >= 1e6) return show(value, { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 2 })
  if (value >= 1000) return show(value, { maximumFractionDigits: 0, minimumFractionDigits: 0 })
  const smallest = 10 ** -(new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2)
  if (each && value > 0 && value < smallest) return show(value, { minimumFractionDigits: 0, maximumSignificantDigits: 2 })
  if (value > 0 && value < smallest) return `<${show(smallest, {})}`
  return show(value, {})
}

/**
 * An eight-decimal price split into the zeros that only hold its place and the
 * digits that say what it is. Below one, everything from the first real digit
 * on counts, so 0.00006100 reads as 6100. From one up, it is the zeros padding
 * the end that step back.
 */
export function splitZeros(text: string): [before: string, digits: string, after: string] {
  if (!/^\d.*\D\d{8}$/.test(text)) return ['', text, '']
  const before = /^0\D0*/.exec(text)?.[0]
  if (before) return [before, text.slice(before.length), '']
  const after = /\D?0+$/.exec(text)?.[0] ?? ''
  return ['', text.slice(0, text.length - after.length), after]
}
