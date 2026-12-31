'use client'

import { DepthCard } from '@/components/home/depth-card'
import { HoldersCard } from '@/components/home/holders-card'
import { Hero } from '@/components/home/hero'
import { LiveActivity } from '@/components/home/live-table'
import { SalesChart } from '@/components/home/sales-chart'
import { SellWall } from '@/components/home/sell-wall'
import { HomeTradeProvider } from '@/components/home/trade-state'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'

/** Fewer sellers' prices than this and the list already says everything a chart would. */
const WALL = 3

/** The homepage about one asset: the same hero, form and lists, with everything else left out. */
export function AssetHome({ asset: asked }: { asset: string }) {
  const subasset = asked.includes('.')
  const { info } = useAssetInfo(subasset ? asked : asked.toUpperCase())
  // A subasset's address bar name is not the one the chain files it under.
  const asset = subasset ? info?.asset ?? '' : asked.toUpperCase()
  const label = info?.asset_longname ?? (subasset ? asked : asset)
  const { dispensers } = useAssetDispensers(asset, 200)
  const { preferred } = useAssetPoolVenue(asset && asset !== 'XCP' ? asset : null)
  if (!asset) return <main className="mx-auto min-h-dvh max-w-7xl px-4 pt-20 text-zinc-400 sm:px-6">Loading {label}…</main>
  const prices = new Set(dispensers.filter((d) => Number(d.give_remaining) > 0).map((d) => d.price_normalized))
  const wall = prices.size >= WALL
  const pool = preferred?.counter_asset === 'XCP' && preferred.asset_reserve > 0
  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
      <HomeTradeProvider key={asset}>
        <Hero asset={{ name: asset, label }} />
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <LiveActivity
            asset={asset}
            above={<SalesChart asset={asset} />}
            // The chart that goes with the open list, or the asset's other one. With neither, there is no market to draw, so who has it.
            beside={(tab) => (
              wall && (tab === 'Dispensers' || !pool) ? <SellWall assets={[asset]} /> : pool ? <DepthCard asset={asset} label={label} /> : <HoldersCard asset={asset} />
            )}
          />
        </div>
      </HomeTradeProvider>
    </main>
  )
}
