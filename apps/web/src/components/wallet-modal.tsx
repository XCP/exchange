'use client'

import Image from 'next/image'
import { Dialog as D } from 'radix-ui'
import { trackOnce } from '@/lib/analytics'
import type { WalletChooserState } from '@xcp/wallet-sdk/react'

const ACTION = 'flex h-10 shrink-0 items-center rounded-full px-4 text-[15px] font-semibold transition-colors'

/**
 * Store links when no wallet is installed, a choice when more than one is.
 * Every supported wallet is listed either way, recommended first.
 */
export function WalletModal({ chooser }: { chooser: WalletChooserState }) {
  return (
    <D.Root open onOpenChange={(open) => { if (!open) chooser.close() }}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[100] bg-black/75" />
        <D.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[100] w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-zinc-900 p-4 shadow-2xl shadow-black/60 focus:outline-none">
          <div className="mb-3 flex items-center justify-between pl-2">
            <D.Title className="text-xl font-semibold tracking-[-0.02em] text-zinc-50">{chooser.action === 'install' ? 'Get a wallet' : 'Choose a wallet'}</D.Title>
            <D.Close aria-label="Close" className="flex size-10 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-50">
              <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M3 3l10 10M13 3L3 13" /></svg>
            </D.Close>
          </div>
          <ul className="space-y-1.5">
            {chooser.candidates.map((wallet, i) => {
              const tone = i === 0 ? 'bg-zinc-100 text-zinc-950 hover:bg-white' : 'bg-zinc-700/70 text-zinc-100 hover:bg-zinc-600'
              return (
                <li key={wallet.id} className="flex h-16 items-center gap-3 rounded-2xl bg-zinc-800/60 pl-4 pr-3">
                  {wallet.icon
                    ? <Image src={wallet.icon} alt="" width={36} height={36} className="size-9 rounded-xl" unoptimized />
                    : <span aria-hidden className="flex size-9 items-center justify-center rounded-xl bg-zinc-700 font-semibold text-zinc-300">{wallet.name.charAt(0)}</span>}
                  <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">{wallet.name}</span>
                  {wallet.installed
                    ? <button type="button" onClick={() => void chooser.choose(wallet.id)} className={`${ACTION} ${tone}`}>Connect</button>
                    : <a href={wallet.installUrl} onClick={() => trackOnce('wallet install')} target="_blank" rel="noopener noreferrer" className={`${ACTION} ${tone}`}>Install</a>}
                </li>
              )
            })}
          </ul>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
