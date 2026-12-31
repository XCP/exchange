'use client'

import { PANEL } from '@/components/home/live-table'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useHolders } from '@/lib/hooks/useHolders'
import { useDisplayPreferences } from '@/lib/display-preferences'

const SHOWN = 10

/**
 * Who has it, most first. Stands beside the lists of an asset nobody is making
 * a market in, where who holds the rest matters more than a depth that is not there.
 */
export function HoldersCard({ asset }: { asset: string }) {
  const { info } = useAssetInfo(asset)
  const { holders, total, isLoading } = useHolders(asset, info?.supply)
  const { quantity } = useDisplayPreferences()
  const top = [...holders].sort((a, b) => b.balanceRaw - a.balanceRaw).slice(0, SHOWN)
  const share = (p: number) => (p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`)
  return (
    <section aria-label="Holders" className={`tabular-nums xl:sticky xl:top-20 ${PANEL}`}>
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
        </>
      )}
    </section>
  )
}
