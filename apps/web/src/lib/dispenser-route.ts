import { big, num, ROUND_DOWN } from '@/utils/numeric'
import type { Dispenser } from '@/types/trading'

type Offer = Pick<Dispenser, 'give_remaining' | 'give_quantity' | 'give_quantity_normalized' | 'satoshirate' | 'tx_hash'>

/**
 * How many whole lots a dispenser can still hand over. A remainder smaller
 * than a lot can never be bought.
 */
export function lotsLeft(d: Offer): number {
  return num(big(d.give_remaining).dividedBy(big(d.give_quantity)).integerValue(ROUND_DOWN))
}

/**
 * Where this much bitcoin buys the most, or null when it does not cover one
 * lot anywhere. A payment reaches one dispenser, so it is never split.
 * Dispensers someone is already paying are taken only when nothing else will do.
 */
export function mostForSats<T extends Offer>(dispensers: T[], sats: string | number, contested: Set<string> = new Set()): { index: number; lots: number } | null {
  const best = (among: (d: T) => boolean) => {
    let found: { index: number; lots: number } | null = null
    let most = big(0)
    dispensers.forEach((d, index) => {
      if (!among(d) || !(Number(d.satoshirate) > 0)) return
      const lots = Math.min(lotsLeft(d), num(big(sats).dividedBy(big(d.satoshirate)).integerValue(ROUND_DOWN)))
      const gets = big(d.give_quantity_normalized).times(lots)
      // Strictly more, so a tie stays with the cheaper one, which comes first.
      if (lots > 0 && gets.isGreaterThan(most)) [found, most] = [{ index, lots }, gets]
    })
    return found
  }
  return best((d) => !contested.has(d.tx_hash)) ?? best(() => true)
}
