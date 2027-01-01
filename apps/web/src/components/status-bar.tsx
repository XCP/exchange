'use client'

import Link from 'next/link'
import { AssetArt, BlockClock } from '@/components/home/live-table'
import { Trollbox } from '@/components/chat/trollbox'
import { SitePresenceBadge } from '@/components/site-presence'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useBtcPrice, useFeeRate, useXcpPrice } from '@/lib/hooks/useNetworkInfo'

/** The three numbers every trade here depends on, always in the same place. */
export function StatusBar() {
  const { money, displayText } = useDisplayPreferences()
  const btc = useBtcPrice()
  const { xcpUsd } = useXcpPrice()
  const fee = useFeeRate()

  return (
    <aside aria-label="Prices and fees" className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/80 bg-zinc-950 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex h-10 max-w-[90rem] items-center gap-x-6 px-4 text-sm tabular-nums text-zinc-400 whitespace-nowrap max-sm:justify-between sm:px-6">
        <Price asset="BTC" value={btc == null ? '–' : money(btc)} />
        <Price asset="XCP" value={xcpUsd == null ? '–' : money(xcpUsd, true)} />
        <span><span className="font-medium text-zinc-100">{fee == null ? '–' : displayText(String(fee))}</span> sat/vB</span>
        <span className="max-md:hidden"><BlockClock /></span>
        <span className="max-sm:hidden sm:ml-auto"><SitePresenceBadge /></span>
        <Trollbox />
      </div>
    </aside>
  )
}

function Price({ asset, value }: { asset: 'XCP' | 'BTC'; value: string }) {
  return (
    <Link href={`/price/${asset}`} className="flex h-full items-center gap-1.5 transition-colors hover:text-zinc-100">
      <AssetArt asset={asset} className="size-4 rounded-full" size={16} />
      {asset} <span className="font-medium text-zinc-100">{value}</span>
    </Link>
  )
}
