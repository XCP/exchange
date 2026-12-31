import { useSyncExternalStore } from 'react'
import { useBalance } from '@/lib/hooks/useBalance'
import { useWallet } from '@/lib/wallet/wallet-context'

/** Holding any of this opens the whole history, page by page. */
export const PASS = 'XCPDEX'

export type Access = 'guest' | 'checking' | 'unknown' | 'none' | 'holder'

const STATES: readonly string[] = ['guest', 'checking', 'unknown', 'none', 'holder']
const never = () => () => {}

/** While building, `?as=holder` shows what a holder sees. Production builds drop this. */
function usePretend(): Access | null {
  const asked = useSyncExternalStore(never, () => (process.env.NODE_ENV === 'development' ? new URLSearchParams(window.location.search).get('as') : null), () => null)
  return asked && STATES.includes(asked) ? (asked as Access) : null
}

/**
 * Whether the connected wallet holds the pass. It decides what this page
 * offers and nothing more: the history is public, so this is a perk and not a lock.
 */
export function useFullHistory(): { access: Access; retry: () => void } {
  const { address, status } = useWallet()
  const connected = status === 'connected' && address ? address : null
  const { balance, balanceError, refreshBalance } = useBalance(connected, connected ? PASS : null)
  const pretend = usePretend()
  const access: Access = !connected ? 'guest' : balance != null ? (balance > 0 ? 'holder' : 'none') : balanceError ? 'unknown' : 'checking'
  return { access: pretend ?? access, retry: () => void refreshBalance() }
}
