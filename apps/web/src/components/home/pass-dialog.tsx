'use client'

import { useEffect, useRef } from 'react'
import { Dialog as D } from 'radix-ui'
import { HomeTrade } from '@/components/home/home-trade'
import { AssetArt } from '@/components/home/live-table'
import { HomeTradeProvider } from '@/components/home/trade-state'
import { AfterTrade } from '@/components/ui/form-notice'
import { trackEvent } from '@/lib/analytics'
import { PASS, passBought } from '@/lib/hooks/useFullHistory'
import { onBroadcast } from '@/lib/wallet/useCompose'
import { useWallet } from '@/lib/wallet/wallet-context'

/** Buying the pass without leaving the list it is for. The form is the site's own, set to it. */
export function PassDialog({ onClose }: { onClose: () => void }) {
  const { address } = useWallet()
  const sent = useRef(false)
  useEffect(() => onBroadcast(() => {
    if (!sent.current) trackEvent('pass bought')
    sent.current = true
  }), [])
  /** The list opens up once this is out of the way, so the receipt can be read first. */
  const close = () => {
    onClose()
    if (sent.current && address) passBought(address)
  }
  return (
    <D.Root open onOpenChange={(open) => { if (!open) close() }}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[60] bg-black/75" />
        <D.Content className="fixed inset-x-0 bottom-0 z-[60] max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl bg-zinc-900 p-4 text-zinc-100 focus:outline-none sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[27rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
          <div className="mb-4 flex items-center gap-3 pl-1">
            <AssetArt asset={PASS} className="size-11 rounded-xl" size={44} />
            <div className="min-w-0 flex-1">
              <D.Title className="text-xl font-semibold tracking-[-0.02em] text-zinc-50">{PASS} pass</D.Title>
              <D.Description className="text-zinc-400">Hold 1 to open every page</D.Description>
            </div>
            <D.Close aria-label="Close" className="flex size-10 shrink-0 items-center justify-center self-start rounded-full text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-50">
              <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M3 3l10 10M13 3L3 13" /></svg>
            </D.Close>
          </div>
          <AfterTrade.Provider value={{ label: 'Open every page', onClick: close }}>
            <HomeTradeProvider><HomeTrade asset={{ name: PASS, label: PASS }} /></HomeTradeProvider>
          </AfterTrade.Provider>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
