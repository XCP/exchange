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
 * What one costs, and in what. Bitcoin prices are in sats, where they are
 * whole numbers, until a million of them; from there BTC is the shorter read.
 *
 * Nothing on Counterparty divides past eight decimals, so no price shows more.
 * Dividing one side of a trade by the other gives digits nobody could pay.
 */
export function readPrice(value: Value, quote: string, locale: NumberLocale): { number: string; unit: string } {
  const n = new BigNumber(value ?? NaN)
  if (!n.isFinite()) return { number: MISSING, unit: '' }
  const sats = quote === 'BTC' && n.lt(0.01)
  const unit = sats ? 'sats' : quote
  // A sat is already the eighth decimal; a cheap token still needs a little more to rank by.
  const amount = sats ? n.shiftedBy(8) : n
  const places = sats ? (amount.gte(100) ? 0 : 2) : 8
  const shown = amount.decimalPlaces(places, BigNumber.ROUND_HALF_UP)
  if (shown.isZero() && !n.isZero()) {
    return { number: `<${localizeDisplay(new BigNumber(10).pow(-places).toFixed(), locale)}`, unit }
  }
  return { number: localizeDisplay(shorten(shown, sats ? 6 : 4, BigNumber.ROUND_HALF_UP), locale), unit }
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
  if (value >= 1e6) return show(value, { notation: 'compact', maximumFractionDigits: 2 })
  if (value >= 1000) return show(value, { maximumFractionDigits: 0, minimumFractionDigits: 0 })
  const smallest = 10 ** -(new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2)
  if (each && value > 0 && value < smallest) return show(value, { minimumFractionDigits: 0, maximumSignificantDigits: 2 })
  if (value > 0 && value < smallest) return `<${show(smallest, {})}`
  return show(value, {})
}

/** The zeros that only hold a small number's place, apart from the digits that say what it is. */
export function splitZeros(text: string): [zeros: string, digits: string] {
  const zeros = /^0\D0+/.exec(text)?.[0] ?? ''
  return [zeros, text.slice(zeros.length)]
}
