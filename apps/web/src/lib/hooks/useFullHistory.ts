import { useSyncExternalStore } from 'react'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useHolding } from '@/lib/hooks/useHolding'
import { useWallet } from '@/lib/wallet/wallet-context'

/** Holding one of this opens the whole history, page by page. It is held, never spent. */
export const PASS = 'XCPDEX'

/** `free` is before any pass exists: nobody is asked for something they could not get. */
export type Access = 'free' | 'guest' | 'checking' | 'unknown' | 'none' | 'holder'

const STATES: readonly string[] = ['free', 'guest', 'checking', 'unknown', 'none', 'holder']
const never = () => () => {}

/** While building, `?as=holder` shows what a holder sees. Production builds drop this. */
function usePretend(): Access | null {
  const asked = useSyncExternalStore(never, () => (process.env.NODE_ENV === 'development' ? new URLSearchParams(window.location.search).get('as') : null), () => null)
  return asked && STATES.includes(asked) ? (asked as Access) : null
}

const BOUGHT_KEY = 'xcpdex:pass:v1'
const BOUGHT = 'pass-bought'
function listen(heard: () => void) {
  window.addEventListener(BOUGHT, heard)
  return () => window.removeEventListener(BOUGHT, heard)
}
function boughtBy(): string | null {
  try { return sessionStorage.getItem(BOUGHT_KEY) } catch { return null }
}

/** Opens the history as soon as a pass is paid for, rather than a block or two later. Lasts as long as the tab, by when the pass itself has arrived. */
export function passBought(address: string) {
  try { sessionStorage.setItem(BOUGHT_KEY, address) } catch { /* It opens when the block does. */ }
  window.dispatchEvent(new Event(BOUGHT))
}

/** What one is allowed, from what is known so far. */
export function accessOf({ supply, failed, address, holding, holdingFailed, bought }: { supply: string | null; failed: boolean; address: string | null; holding: number | null; holdingFailed: boolean; bought: string | null }): Access {
  if (failed || (supply != null && !(Number(supply) > 0))) return 'free'
  if (supply == null) return 'checking'
  if (!address) return 'guest'
  if (bought === address || (holding ?? 0) > 0) return 'holder'
  return holding != null ? 'none' : holdingFailed ? 'unknown' : 'checking'
}

/**
 * Whether the connected wallet holds the pass. It decides what this page
 * offers and nothing more: the history is public, so this is a perk and not a lock.
 */
export function useFullHistory(): { access: Access; retry: () => void } {
  const { address, status } = useWallet()
  const { info, error, notFound } = useAssetInfo(PASS)
  const connected = status === 'connected' && address ? address : null
  const { held, failed, retry } = useHolding(connected, PASS)
  const bought = useSyncExternalStore(listen, boughtBy, () => null)
  const pretend = usePretend()
  const access = accessOf({ supply: info?.supply_normalized ?? null, failed: !!error || notFound, address: connected, holding: held, holdingFailed: failed, bought })
  return { access: pretend ?? access, retry }
}
