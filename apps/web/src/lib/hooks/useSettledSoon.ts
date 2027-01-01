import { useEffect, useRef } from 'react'
import { useSWRConfig } from 'swr'
import { dexUrl } from '@/lib/api/client'

/** When to look, in seconds. The index is usually a few behind the chain. */
const LOOKS = [0, 5, 12, 25]

/**
 * A waiting trade that is gone has most likely been mined, so ask straight away
 * whether its block is in. Every list refreshes itself on a new block; without
 * this they could show the old state for half a minute.
 */
export function useSettledSoon(waiting: string[]) {
  const { mutate } = useSWRConfig()
  const before = useRef<string[]>([])
  const key = waiting.join()
  useEffect(() => {
    const now = key ? key.split(',') : []
    const gone = before.current.some((h) => !now.includes(h))
    before.current = now
    if (!gone) return
    const timers = LOOKS.map((s) => setTimeout(() => void mutate(dexUrl('/block')), s * 1000))
    return () => timers.forEach(clearTimeout)
  }, [key, mutate])
}
