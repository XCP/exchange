'use client'

import { AssetArt, PANEL, TabRow } from '@/components/home/live-table'
import { useUsdPer } from '@/components/home/use-pick'
import { Empty, useStretch, Waiting } from '@/components/list-parts'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useAddressPools, usePools, type PoolSummary } from '@/lib/hooks/usePools'

const ROWS = 10
const xcpIn = (p: PoolSummary) => (p.asset_a === 'XCP' ? p.reserve_a : p.asset_b === 'XCP' ? p.reserve_b : 0)

/** The pools to choose from, beside the form they fill in. */
export function PoolPicker({ address, chosen, mine, onMine, onPick }: { address: string | null; chosen: string | null; mine: boolean; onMine: (mine: boolean) => void; onPick: (pool: PoolSummary) => void }) {
  const { money } = useDisplayPreferences()
  const usdPer = useUsdPer()
  const all = usePools(0, 100, 'volume_30d_value', 'desc', { status: 'active', timeframe: '30d' })
  const own = useAddressPools(address)
  const yours = mine && address != null
  const list = yours ? own : all
  const share = new Map(own.pools.map((p) => [p.lp_asset, p.total_lp_supply_raw > 0 ? p.balance_raw / p.total_lp_supply_raw : 0]))
  const part = (p: PoolSummary) => (yours ? share.get(p.lp_asset) ?? 0 : 1)
  const [rows, more] = useStretch([...list.pools].sort((a, b) => xcpIn(b) * part(b) - xcpIn(a) * part(a)), ROWS)
  const tabs = [{ id: 'all', label: 'Pools' }, ...(address ? [{ id: 'mine', label: 'Yours' }] : [])]
  return (
    <section aria-label="Pools" className={`min-h-96 ${PANEL}`}>
      <TabRow label="Pools" tabs={tabs} value={yours ? 'mine' : 'all'} onChange={(id) => onMine(id === 'mine')} />
      {!rows.length ? (list.isLoading ? <Waiting rows={ROWS} /> : <Empty>{list.error ? 'Could not load pools' : 'No pools'}</Empty>) : (
        <>
          <div aria-hidden className="hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 lg:flex"><span className="flex-1">Pool</span><span className="w-28 text-right">{yours ? 'Yours' : 'In the pool'}</span><span className="w-28 text-right">{yours ? 'Share' : 'Pays a year'}</span></div>
          <ul className="tabular-nums">
            {rows.map((p) => {
              const worth = xcpIn(p) > 0 && usdPer.XCP != null ? money(xcpIn(p) * 2 * part(p) * usdPer.XCP) : '–'
              const last = yours ? `${(part(p) * 100).toFixed(2)}%` : p.implied_fee_apy_30d == null ? '–' : `${(p.implied_fee_apy_30d * 100).toFixed(1)}%`
              return (
                <li key={p.lp_asset}>
                  <button type="button" aria-pressed={p.lp_asset === chosen} onClick={() => onPick(p)} className={`flex h-15 w-full items-center gap-3 rounded-xl px-2 text-left transition-colors hover:bg-zinc-800/60 lg:gap-4 ${p.lp_asset === chosen ? 'bg-zinc-800/60' : ''}`}>
                    <span className="flex shrink-0">{[p.display_base_asset ?? p.asset_a, p.display_quote_asset ?? p.asset_b].map((a, i) => <AssetArt key={a} asset={a} className={`size-9 rounded-full ring-2 ring-[#121215] ${i ? '-ml-2.5' : ''}`} size={36} />)}</span>
                    <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">{p.display_base_asset ?? p.asset_a} / {p.display_quote_asset ?? p.asset_b}</span>
                    <span className="flex flex-col text-right lg:flex-row lg:gap-4"><span className="text-zinc-100 lg:w-28">{worth}</span><span className="text-sm text-zinc-400 lg:w-28 lg:text-base lg:text-zinc-100">{last}</span></span>
                  </button>
                </li>
              )
            })}
          </ul>
          {more}
        </>
      )}
    </section>
  )
}
