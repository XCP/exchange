'use client'

import { useCompose as useSdkCompose } from '@xcp/wallet-sdk/react'
import { trackTx } from '@/lib/analytics'

const options = {
  // Every broadcast funnels through here, so no widget has to remember to report its conversion.
  onBroadcast: (txid: string, type: string) => trackTx(txid, type),
}

/** The SDK's compose → sign → broadcast pipeline, reporting each broadcast as a conversion. */
export function useCompose() {
  const compose = useSdkCompose(options)
  // The SDK explains itself at length. In a form the fact is enough.
  return compose.error?.startsWith('No spendable bitcoin') ? { ...compose, error: 'No BTC for the network fee' } : compose
}
