'use client'

import { useContext, useEffect, useState } from 'react'
import { useCompose as useSdkCompose } from '@xcp/wallet-sdk/react'
import { trackOnce, trackTx } from '@/lib/analytics'
import type { Trade } from '@/lib/receipt'
import { ShowReceipt } from '@/lib/wallet/show-receipt'

const heard = new Set<(txid: string, type: string) => void>()
/** Tells whoever asks of every transaction sent from here. Returns the way to stop. */
export function onBroadcast(hear: (txid: string, type: string) => void) {
  heard.add(hear)
  return () => { heard.delete(hear) }
}

/** Saying no in the wallet: a choice, not a fault. */
const DECLINED = 4001

/** The SDK's compose → sign → broadcast pipeline, reporting each broadcast as a conversion. */
export function useCompose() {
  const show = useContext(ShowReceipt)
  /** What is about to be sent, for the receipt to say once it has been. */
  const [trade, describe] = useState<Trade | null>(null)
  const compose = useSdkCompose({
    // Every broadcast funnels through here, so no widget has to remember to report its conversion.
    onBroadcast: (txid, type) => {
      trackTx(txid, type)
      heard.forEach((hear) => hear(txid, type))
      if (trade) show?.({ txid, trade, at: Math.floor(Date.now() / 1000) })
    },
  })
  const failed = compose.status !== 'error' ? null : compose.errorDetails?.walletCode === DECLINED ? 'declined' : 'failed'
  useEffect(() => { if (failed) trackOnce(`trade ${failed}`) }, [failed])
  // The SDK explains itself at length. In a form the fact is enough.
  return compose.error?.startsWith('No spendable bitcoin') ? { ...compose, describe, error: 'No BTC for the network fee' } : { ...compose, describe }
}
