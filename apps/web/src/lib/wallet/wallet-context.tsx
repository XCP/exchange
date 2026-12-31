'use client'

import { type ReactNode, useEffect } from 'react'
import {
  type ProofStatus,
  type WalletReadyState,
  WalletProvider as SdkWalletProvider,
  useWallet as useSdkWallet,
} from '@xcp/wallet-sdk/react'
import { CASATOOKAN_WALLET, discoverWallets, KNOWN_WALLETS } from '@xcp/wallet-sdk/web'
import { trackWallet } from '@/lib/analytics'
import '@/lib/wallet/sdk-config'

export type { ProofStatus }

/** The site's vocabulary. `locked` reads as connected: the grant stands, and a signing call opens the unlock screen. */
export type XcpWalletStatus = 'not_detected' | 'disconnected' | 'connected'

const STATUS: Record<WalletReadyState, XcpWalletStatus> = {
  detecting: 'not_detected',
  not_installed: 'not_detected',
  disconnected: 'disconnected',
  connected: 'connected',
  locked: 'connected',
  // The wallet was updated under this page: signing is off, and the connect button reloads the page.
  reload_required: 'disconnected',
}

// The wallet funnel: every trade is behind a signature, and the number that matters is who tried and could not.
const events = {
  onMissing: () => trackWallet('missing'),
  onRejected: () => trackWallet('rejected'),
}

const wallets = discoverWallets(
  process.env.NEXT_PUBLIC_CASATOOKAN_ENABLED !== 'false'
    ? [...KNOWN_WALLETS, CASATOOKAN_WALLET]
    : KNOWN_WALLETS,
)

export function WalletProvider({ children }: { children: ReactNode }) {
  return (
    <SdkWalletProvider wallets={wallets} events={events}>
      <ConnectedVisitor />
      {children}
    </SdkWalletProvider>
  )
}

/**
 * Counts a visitor with a connected wallet, once per session and address. The SDK's `onConnected` only
 * fires for a click on Connect, so a returning visitor whose grant was restored would never be counted.
 */
function ConnectedVisitor() {
  const { address, status } = useWallet()
  useEffect(() => {
    if (address && status === 'connected') trackWallet('connected', address)
  }, [address, status])
  return null
}

export function useWallet() {
  const wallet = useSdkWallet()
  return { ...wallet, status: STATUS[wallet.readyState] }
}
