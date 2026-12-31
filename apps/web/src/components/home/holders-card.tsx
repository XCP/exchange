'use client'

import { useState } from 'react'
import { PANEL } from '@/components/home/live-table'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useHolders } from '@/lib/hooks/useHolders'
import { useDisplayPreferences } from '@/lib/display-preferences'

const SHOWN = 10
/** Under a market's own card, which has the first claim on the space. */
const BRIEF = 6
const MORE = 'mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-zinc-800 font-semibold text-zinc-100 transition-colors hover:bg-zinc-700'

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
      {top.length === 0 ? <p className="px-2 py-10 text-zinc-400">{isLoading ? 'Loading holders…' : 'Nobody holds any right now.'}</p> : (
        <>
          <div aria-hidden className="mt-3 flex h-8 items-center px-2 text-sm text-zinc-500">
            <span className="flex-1">Address</span><span className="w-20 text-right">Holds</span><span className="w-16 text-right">Share</span>
          </div>
          <ol>
            {top.map((h) => (
              <li key={h.address}>
                <a href={`https://www.xcp.io/address/${h.address}`} target="_blank" rel="noopener noreferrer" title={h.address} className="flex h-10 items-center rounded-xl px-2 transition-colors hover:bg-zinc-800/60">
                  <span className="min-w-0 flex-1 truncate text-zinc-300">{h.tag || h.addressShort}</span>
                  <span className="w-20 truncate text-right text-zinc-100">{quantity(h.balance.replaceAll(',', ''))}</span>
                  <span className="w-16 text-right text-zinc-400">{share(h.percentage)}</span>
                </a>
              </li>
            ))}
          </ol>
          {/* The rest of what came with the page, and past that, the explorer, which has every one. */}
          {!open && holders.length > few ? <button type="button" onClick={() => setOpen(true)} className={MORE}>Show more</button>
            : open && total > holders.length && <a href={`https://www.xcp.io/asset/${encodeURIComponent(asset)}`} target="_blank" rel="noopener noreferrer" className={MORE}>All on XCP.io <span aria-hidden>↗</span></a>}
        </>
      )}
    </section>
  )
}
