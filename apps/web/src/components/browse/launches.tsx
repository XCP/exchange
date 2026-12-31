'use client'

import { AssetArt } from '@/components/home/live-table'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { launchRaised, useLaunches, XCP69_MIN_MINTERS, type Launch } from '@/lib/hooks/useLaunches'
import { XCP_FUN_BASE } from '@/utils/constants'

const PHASES = { minting: 'Minting now', scheduled: 'Opening soon', graduated: 'Now a pool' } as const
type Phase = keyof typeof PHASES

/** Tokens on their way to a pool of their own. Minting them happens on xcp.fun; this is what is coming. */
export function Launches() {
  const { launches, isLoading, error } = useLaunches()
  if (isLoading) return <div aria-busy="true" className="h-96" />
  if (error) return <p className="px-2 py-14 text-zinc-500">Could not reach xcp.fun just now.</p>
  const groups = (Object.keys(PHASES) as Phase[]).map((phase) => ({ phase, items: launches.filter((l) => l.phase === phase).sort((a, b) => b.minters - a.minters) })).filter((g) => g.items.length)
  if (!groups.length) return <p className="px-2 py-14 text-zinc-500">Nothing is launching right now.</p>
  return (
    <div className="space-y-5">
      <p className="max-w-2xl px-2 pt-2 text-pretty text-zinc-400">A launch that sells out to at least {XCP69_MIN_MINTERS} people becomes a pool here, with its liquidity locked in for good. Minting happens on xcp.fun.</p>
      {groups.map((g) => (
        <div key={g.phase}>
          <h3 className="flex h-10 items-center px-2 font-semibold text-zinc-200">{PHASES[g.phase]}</h3>
          <ul>{g.items.map((l) => <Row key={l.tx_hash} launch={l} />)}</ul>
        </div>
      ))}
    </div>
  )
}

function Row({ launch: l }: { launch: Launch }) {
  const { quantity } = useDisplayPreferences()
  const label = l.asset_longname ?? l.asset
  const done = l.phase === 'graduated'
  return (
    <li>
      <a href={done ? `/${encodeURIComponent(label)}` : `${XCP_FUN_BASE}/${encodeURIComponent(l.asset)}`} {...(done ? {} : { target: '_blank', rel: 'noopener noreferrer' })} className="flex h-15 items-center gap-3 rounded-xl px-2 tabular-nums transition-colors hover:bg-zinc-800/60 lg:gap-4">
        <AssetArt asset={l.asset} className="size-9 rounded-lg" size={36} />
        <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">{label}</span>
        <span className="text-right text-zinc-300">{l.minters.toLocaleString('en-US')} {l.minters === 1 ? 'person' : 'people'}</span>
        <span className="w-28 text-right text-zinc-100">{quantity(launchRaised(l))} <span className="text-zinc-500">XCP</span></span>
      </a>
    </li>
  )
}
