import { useSyncExternalStore } from 'react'

let now = 0
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!timer) {
    now = Math.floor(Date.now() / 1000)
    timer = setInterval(() => {
      now = Math.floor(Date.now() / 1000)
      for (const l of listeners) l()
    }, 1000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}

/** The current unix second, shared by one timer for the whole page. Zero while server-rendering. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => now, () => 0)
}
