'use client'

import { useEffect } from 'react'
import { useCompose as useSdkCompose } from '@xcp/wallet-sdk/react'
import { trackOnce, trackTx } from '@/lib/analytics'

const heard = new Set<(txid: string, type: string) => void>()
/** Tells whoever asks of every transaction sent from here. Returns the way to stop. */
export function onBroadcast(hear: (txid: string, type: string) => void) {
  heard.add(hear)
  return () => { heard.delete(hear) }
}

const options = {
  // Every broadcast funnels through here, so no widget has to remember to report its conversion.
  onBroadcast: (txid: string, type: string) => {
    trackTx(txid, type)
    heard.forEach((hear) => hear(txid, type))
  },
}

/** Saying no in the wallet: a choice, not a fault. */
const DECLINED = 4001

/** The SDK's compose → sign → broadcast pipeline, reporting each broadcast as a conversion. */
export function useCompose() {
  const compose = useSdkCompose(options)
  const failed = compose.status !== 'error' ? null : compose.errorDetails?.walletCode === DECLINED ? 'declined' : 'failed'
  useEffect(() => { if (failed) trackOnce(`trade ${failed}`) }, [failed])
  // The SDK explains itself at length. In a form the fact is enough.
  return compose.error?.startsWith('No spendable bitcoin') ? { ...compose, error: 'No BTC for the network fee' } : compose
}
