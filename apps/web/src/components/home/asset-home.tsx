'use client'

import { Suspense } from 'react'
import { AssetHistory } from '@/components/home/asset-history'
import { DepthCard } from '@/components/home/depth-card'
import { FromLink } from '@/components/home/from-link'
import { HoldersCard } from '@/components/home/holders-card'
import { Hero } from '@/components/home/hero'
import { LiveActivity, PANEL } from '@/components/home/live-table'
import { SellWall } from '@/components/home/sell-wall'
import { SetStrip } from '@/components/home/set-strip'
import { HomeTradeProvider } from '@/components/home/trade-state'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { sellWall } from '@/lib/sell-wall'

/** Fewer sellers' prices than this and the list already says everything a chart would. */
const WALL = 3

/** The homepage about one asset: the same hero, form and lists, with everything else left out. */
export function AssetHome({ asset: asked }: { asset: string }) {
  const subasset = asked.includes('.')
  const { info } = useAssetInfo(subasset ? asked : asked.toUpperCase())
  // A subasset's address bar name is not the one the chain files it under.
  const asset = subasset ? info?.asset ?? '' : asked.toUpperCase()
  const label = info?.asset_longname ?? (subasset ? asked : asset)
  const { dispensers, isLoading: counting } = useAssetDispensers(asset, 200)
  const { preferred, isLoading: pooling } = useAssetPoolVenue(asset && asset !== 'XCP' ? asset : null)
  if (!asset) return <main className="mx-auto min-h-dvh max-w-7xl px-4 pt-20 text-zinc-400 sm:px-6">Loading {label}…</main>
  const wall = sellWall(dispensers).length >= WALL
  const pool = preferred?.counter_asset === 'XCP' && preferred.asset_reserve > 0
  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
      <HomeTradeProvider key={asset}>
        <Suspense><FromLink asset={asset} label={label} /></Suspense>
        <Hero asset={{ name: asset, label }} />
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <LiveActivity
            asset={asset}
            above={<AssetHistory asset={asset} />}
            // The chart that goes with the open list, or the asset's other one, and who has it. A quiet asset has only the second.
            beside={(tab) => {
              // Which cards there are is not known yet: one put in above the holders would push them down.
              if (counting || pooling) return <div aria-busy className={`h-96 ${PANEL}`} />
              const market = wall && (tab === 'Dispensers' || !pool) ? <SellWall assets={[asset]} /> : pool && <DepthCard asset={asset} label={label} />
              return <div className="min-w-0 space-y-4">{market}<HoldersCard asset={asset} brief={!!market} /></div>
            }}
          />
        </div>
        <SetStrip asset={asset} />
      </HomeTradeProvider>
    </main>
  )
}
