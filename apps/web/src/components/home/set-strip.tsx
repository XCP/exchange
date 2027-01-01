'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { Digits, PANEL } from '@/components/home/live-table'
import { useUsdPer } from '@/components/home/use-pick'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useAssetSummary } from '@/lib/hooks/useAssetSummary'
import { useDispensersLatest } from '@/lib/hooks/useDispensersLatest'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { newestInSet } from '@/lib/newest-in-set'
import { XCP_IMG_BASE } from '@/utils/constants'

const SHOWN = 6

/** What else from the same set has just been put up for sale, so one card leads to the next. */
export function SetStrip({ asset }: { asset: string }) {
  const { collection } = useAssetSummary(asset)
  return collection ? <Newest key={collection.slug} slug={collection.slug} name={collection.name} except={asset} /> : null
}

function Newest({ slug, name, except }: { slug: string; name: string; except: string }) {
  const orders = useLatestOrders('open', { tag: slug, side: 'sell', includeTotal: false })
  const dispensers = useDispensersLatest({ tag: slug, status: 'open', includeTotal: false }, 40)
  const height = useLatestBlock()?.height ?? null
  const usdPer = useUsdPer()
  const { price, money } = useDisplayPreferences()
  const listed = useMemo(
    () => newestInSet(orders.orders, dispensers.dispensers, height, usdPer).filter((l) => l.asset !== except).slice(0, SHOWN),
    [orders.orders, dispensers.dispensers, height, usdPer, except],
  )
  // Fewer than a row of them looks like something failed to load.
  if (listed.length < SHOWN) return null
  return (
    <section aria-label={`Newly listed in ${name}`} className={`mt-4 ${PANEL}`}>
      <h2 className="px-2 text-xl font-semibold text-zinc-100">Newly listed in {name}</h2>
      <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 px-2 tabular-nums sm:grid-cols-3 lg:grid-cols-6">
        {listed.map((l) => {
          const p = price(l.each, l.unit)
          return (
            <li key={l.asset}>
              <Link href={`/${encodeURIComponent(l.label)}`} prefetch={false} className="group block">
                <Card asset={l.asset} label={l.label} />
                <span className="mt-3 block truncate font-medium text-zinc-100">{l.label}</span>
                <span className="block truncate text-sm text-zinc-400"><span className="text-zinc-200"><Digits>{p.number}</Digits></span> {p.unit}</span>
                <span className="block text-sm text-zinc-500">{money(l.usd, true)}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Card({ asset, label }: { asset: string; label: string }) {
  const [broken, setBroken] = useState(false)
  return (
    <span className="relative flex aspect-[5/7] items-center justify-center overflow-hidden rounded-xl bg-zinc-950/60 transition-colors group-hover:bg-zinc-800/60">
      {broken ? <span className="text-sm text-zinc-500">No picture</span>
        : <Image src={`${XCP_IMG_BASE}/card/${encodeURIComponent(asset)}`} alt={label} fill unoptimized loading="lazy" sizes="200px" onError={() => setBroken(true)} className="object-contain p-1.5" />}
    </span>
  )
}
