import { useMemo } from 'react'
import { usePriceHistory } from '@/lib/hooks/usePriceHistory'
import { rater } from '@/lib/sales'

/** Dollars per XCP or BTC on the day of a time; undefined until the calendar is here, null where there is no rate. */
export type RateThen = (time: number | null, quote: string) => number | null | undefined

export function useRateThen(): RateThen {
  const { rows } = usePriceHistory(true)
  return useMemo(() => {
    const rate = rater(rows)
    return (time, quote) => (rows.length === 0 ? undefined : time == null ? null : rate(time, quote))
  }, [rows])
}
