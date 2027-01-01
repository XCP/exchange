'use client'

import { useState } from 'react'
import { AddressLink } from '@/components/address-link'
import { PANEL } from '@/components/home/live-table'
import { ListFoot, MORE_BUTTON, ShowMore } from '@/components/list-parts'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useHolders } from '@/lib/hooks/useHolders'
import { useDisplayPreferences } from '@/lib/display-preferences'

const SHOWN = 10
/** Under a market's own card, which has the first claim on the space. */
const BRIEF = 6

/** Who has it, most first. */
export function HoldersCard({ asset, brief = false }: { asset: string; brief?: boolean }) {
  const { info } = useAssetInfo(asset)
  const { holders, total, isLoading } = useHolders(asset, info?.supply)
  const { quantity } = useDisplayPreferences()
  const [open, setOpen] = useState(false)
  const few = brief ? BRIEF : SHOWN
  const top = [...holders].sort((a, b) => b.balanceRaw - a.balanceRaw).slice(0, open ? undefined : few)
  const share = (p: number) => (p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`)
  return (
    <section aria-label="Holders" className={`tabular-nums ${PANEL}`}>
      <div className="flex items-baseline justify-between px-2">
        <h2 className="text-xl font-semibold text-zinc-100">Holders</h2>
        {total > 0 && <span className="text-sm text-zinc-400">{quantity(total)} {total === 1 ? 'address' : 'addresses'}</span>}
      </div>
      {top.length === 0 ? <p className="px-2 py-10 text-zinc-400">{isLoading ? 'Loading…' : 'No holders'}</p> : (
        <>
          <div aria-hidden className="mt-3 flex h-8 items-center px-2 text-sm text-zinc-500">
            <span className="flex-1">Address</span><span className="w-20 text-right">Holds</span><span className="w-16 text-right">Share</span>
          </div>
          <ol>
            {top.map((h) => (
              <li key={h.address}>
                <AddressLink address={h.address} className="flex h-10 items-center rounded-xl px-2 transition-colors hover:bg-zinc-800/60">
                  <span className="min-w-0 flex-1 truncate text-zinc-300">
                    {h.known?.kind === 'exchange' ? h.known.name : h.addressShort}
                    {h.known && <span role="img" aria-label={h.known.kind === 'burn' ? 'Burn address' : 'Exchange'} className="ml-1.5">{h.known.kind === 'burn' ? '🔥' : '🏦'}</span>}
                  </span>
                  <span className="w-20 truncate text-right text-zinc-100">{quantity(h.balance.replaceAll(',', ''))}</span>
                  <span className="w-16 text-right text-zinc-400">{share(h.percentage)}</span>
                </AddressLink>
              </li>
            ))}
          </ol>
          {/* The rest of what came with the page, and past that, the explorer, which has every one. */}
          {!open && holders.length > few ? <ListFoot><ShowMore onClick={() => setOpen(true)} /></ListFoot>
            : open && total > holders.length && <ListFoot><a href={`https://www.xcp.io/asset/${encodeURIComponent(asset)}`} target="_blank" rel="noopener noreferrer" className={`${MORE_BUTTON} flex-1`}>All on XCP.io <span aria-hidden>↗</span></a></ListFoot>}
        </>
      )}
    </section>
  )
}
