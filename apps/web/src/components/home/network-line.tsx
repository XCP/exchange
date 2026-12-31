'use client'

import Link from 'next/link'
import { useBtcPrice, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useDisplayPreferences } from '@/lib/display-preferences'

/** The two prices everything here is quoted in. */
export function NetworkLine() {
  const { fiat } = useDisplayPreferences()
  const { xcpUsd } = useXcpPrice()
  const btc = useBtcPrice()
  return (
    <dl className="mt-9 flex gap-10 tabular-nums">
      {([['XCP', xcpUsd], ['BTC', btc]] as const).map(([asset, usd]) => (
        <div key={asset}>
          <dt className="text-zinc-500">
            <Link href={`/price/${asset}`} className="transition-colors hover:text-zinc-200">{asset}</Link>
          </dt>
          <dd className="mt-0.5 text-2xl font-medium tracking-tight text-zinc-100">{usd == null ? '–' : fiat(usd)}</dd>
        </div>
      ))}
    </dl>
  )
}
