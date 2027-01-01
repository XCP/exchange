'use client'

import Link from 'next/link'
import { AssetArt } from '@/components/home/live-table'
import { Empty, MORE_BUTTON, Waiting } from '@/components/list-parts'
import { useUsdPer } from '@/components/home/use-pick'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useAddressPools, type AddressPoolSummary } from '@/lib/hooks/usePools'

/** What an address has in pools, and the way to put in more or take it out. */
export function YourPools({ address, mine = true }: { address: string; mine?: boolean }) {
  const { pools, isLoading, error } = useAddressPools(address)
  if (isLoading && !pools.length) return <Waiting rows={2} />
  if (!pools.length) return error ? <Empty>Could not load pools</Empty> : <Empty action={mine && <Link href="/liquidity/deposit" className={MORE_BUTTON}>Add liquidity</Link>}>No pools</Empty>
  return <ul className="space-y-2">{pools.map((p) => <Share key={p.lp_asset} pool={p} mine={mine} />)}</ul>
}

function Share({ pool: p, mine }: { pool: AddressPoolSummary; mine: boolean }) {
  const { quantity, money } = useDisplayPreferences()
  const usdPer = useUsdPer()
  const share = p.total_lp_supply_raw > 0 ? p.balance_raw / p.total_lp_supply_raw : 0
  const [xcp, xcpFees] = p.asset_a === 'XCP' ? [p.reserve_a, p.implied_fees_a] : p.asset_b === 'XCP' ? [p.reserve_b, p.implied_fees_b] : [null, null]
  const worth = xcp == null || usdPer.XCP == null ? null : xcp * share * 2 * usdPer.XCP
  const pair = `${encodeURIComponent(p.asset_a)}/${encodeURIComponent(p.asset_b)}`
  const button = 'flex h-11 flex-1 items-center justify-center rounded-full bg-zinc-700 px-5 font-semibold text-zinc-50 transition-colors hover:bg-zinc-600 sm:flex-none'
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl bg-zinc-800/50 px-4 py-4 tabular-nums">
      <span className="flex">{[p.asset_a, p.asset_b].map((a, i) => <AssetArt key={a} asset={a} size={40} className={`size-10 rounded-full ring-2 ring-zinc-900 ${i ? '-ml-3' : ''}`} />)}</span>
      <div className="min-w-0 flex-1">
        <Link href={`/${p.lp_asset}`} prefetch={false} className="font-semibold text-zinc-50 underline-offset-4 hover:underline">{p.display_pair ?? p.pair}</Link>
        <p className="text-zinc-400">{quantity(p.reserve_a * share)} {p.asset_a} and {quantity(p.reserve_b * share)} {p.asset_b}</p>
      </div>
      <div className="text-right">
        <p className="font-semibold text-zinc-50">{money(worth)}</p>
        <p className="text-sm text-zinc-400">{share > 0 && share < 0.0001 ? 'under 0.01' : (share * 100).toFixed(2)}% of the pool{!!xcpFees && usdPer.XCP != null && `, about ${money(xcpFees * 2 * usdPer.XCP)} earned`}</p>
      </div>
      {mine && <div className="flex w-full gap-2 sm:w-auto">
        <Link href={`/liquidity/deposit/${pair}`} className={button}>Add</Link>
        <Link href={`/liquidity/withdrawal/${pair}`} className={button}>Take out</Link>
      </div>}
    </li>
  )
}
