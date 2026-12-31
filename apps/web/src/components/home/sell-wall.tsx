'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { AssetArt, LiveDot, PANEL, useMarketFormat } from '@/components/home/live-table'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useMempoolDispenses } from '@/lib/hooks/useMempool'
import { useBtcPrice } from '@/lib/hooks/useNetworkInfo'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { sellWall } from '@/lib/sell-wall'

const ASSETS = ['XCP', 'PEPECASH']
const LEVELS = 14

/**
 * What XCP and PEPECASH cost in bitcoin right now, and how much stands in the
 * way of the price moving. Bars are the size of each level, so a wall looks
 * like one. A level somebody is already buying from is marked.
 */
export function SellWall() {
  const [asset, setAsset] = useState(ASSETS[0])
  const { dispensers, isLoading } = useAssetDispensers(asset)
  const buying = useMempoolDispenses()
  const btcUsd = useBtcPrice()
  const { fiat, formatAmount } = useDisplayPreferences()
  const { short } = useMarketFormat()
  const levels = useMemo(() => sellWall(dispensers, LEVELS), [dispensers])
  const biggest = Math.max(1, ...levels.map((l) => l.amount))
  const best = levels[0]
  const usd = best && btcUsd != null ? (best.price / 1e8) * btcUsd : null

  return (
    <section aria-label="Sell wall" className={`self-start ${PANEL}`}>
      <div className="flex h-11 items-center gap-5">
        {ASSETS.map((a) => (
          <button
            key={a}
            type="button"
            aria-pressed={asset === a}
            onClick={() => setAsset(a)}
            className={`flex h-11 items-center gap-2 text-lg font-semibold tracking-tight transition-colors sm:text-xl ${asset === a ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
          >
            <AssetArt asset={a} className="size-5 rounded-full" size={20} />
            {a}
          </button>
        ))}
      </div>
      {!best ? (
        <p className="py-10 text-zinc-500">{isLoading ? 'Loading sellers…' : `Nobody is selling ${asset} for BTC right now.`}</p>
      ) : (
        <div className="tabular-nums">
          <p className="mt-2 text-zinc-400">
            From <span className="font-semibold text-zinc-100">{short(best.price)} sats</span>
            {usd != null && usd >= 0.01 && <>, {fiat(usd).replace(/^USD\s/, '$')}</>}
          </p>
          <div aria-hidden className="mt-2 flex h-9 items-center px-2 text-sm text-zinc-500">
            <span className="w-20">Sats</span>
            <span className="flex-1 text-right">For sale</span>
            <span className="w-28 text-right">BTC to clear</span>
          </div>
          <ol>
            {levels.map((l) => (
              <li key={l.price} className="relative">
                <Link href={`/buy/${asset}`} className="relative mb-px flex h-9 items-center px-2 transition-colors hover:bg-zinc-800/60">
                  <span aria-hidden className="absolute inset-y-0 left-0 rounded-r bg-red-500/15" style={{ width: `${Math.max(1, (l.amount / biggest) * 100)}%` }} />
                  <span className="relative flex w-20 items-center gap-2 font-medium text-red-300">
                    {short(l.price)}
                    {l.txHashes.some((t) => buying.has(t)) && <><LiveDot /><span className="sr-only">being bought now</span></>}
                  </span>
                  <span className="relative flex-1 text-right text-zinc-100">{formatAmount(l.amount)}</span>
                  <span className="relative w-28 text-right text-zinc-400">{l.clears.toFixed(l.clears < 1 ? 4 : 2)}</span>
                </Link>
              </li>
            ))}
          </ol>
          <Link href={`/buy/${asset}`} className="mt-4 flex h-12 items-center justify-center rounded-full bg-zinc-800 font-semibold text-zinc-100 transition-colors hover:bg-zinc-700">
            Buy {asset}
          </Link>
        </div>
      )}
    </section>
  )
}
