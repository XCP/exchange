'use client'

import { DepthCard } from '@/components/home/depth-card'
import { Hero } from '@/components/home/hero'
import { LiveActivity } from '@/components/home/live-table'
import { SalesChart } from '@/components/home/sales-chart'
import { SellWall } from '@/components/home/sell-wall'
import { HomeTradeProvider } from '@/components/home/trade-state'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'

/** Fewer prices than this and the lists already say everything a chart would. */
const WALL = 3

/** The homepage about one asset: the same hero, form and lists, with everything else left out. */
export function AssetHome({ asset: asked }: { asset: string }) {
  const subasset = asked.includes('.')
  const { info } = useAssetInfo(subasset ? asked : asked.toUpperCase())
  // A subasset's address bar name is not the one the chain files it under.
  const asset = subasset ? info?.asset ?? '' : asked.toUpperCase()
  const label = info?.asset_longname ?? (subasset ? asked : asset)
  const { dispensers } = useAssetDispensers(asset, 200)
  if (!asset) return <main className="mx-auto min-h-dvh max-w-7xl px-4 pt-20 text-zinc-400 sm:px-6">Loading {label}…</main>
  const prices = new Set(dispensers.filter((d) => Number(d.give_remaining) > 0).map((d) => d.price_normalized))
  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
      <HomeTradeProvider key={asset}>
        <Hero asset={{ name: asset, label }} />
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <LiveActivity
            asset={asset}
            // Sales belong beside everything; the chart under them is about the list that is open.
            beside={(tab) => (
              <div className="space-y-4">
                <SalesChart asset={asset} />
                {(tab === 'Orders' || tab === 'Matches' || tab === 'Pool') && <DepthCard asset={asset} label={label} />}
                {tab === 'Dispensers' && prices.size >= WALL && <SellWall assets={[asset]} />}
              </div>
            )}
          />
        </div>
      </HomeTradeProvider>
    </main>
  )
}
