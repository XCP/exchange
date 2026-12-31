'use client'

import Link from 'next/link'
import { useBtcPrice, useFeeRate, useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useSatsMode } from '@/lib/sats-context'

const LINKS = [
  { label: 'Portfolio', href: '/portfolio' },
  { label: 'XCP price', href: '/price/XCP' },
  { label: 'Settings', href: '/settings' },
  { label: 'Our data', href: '/methodology' },
  { label: 'Status', href: '/status' },
  { label: 'XCP.io', href: 'https://www.xcp.io' },
  { label: 'GitHub', href: 'https://github.com/CounterpartyXCP' },
  { label: 'Docs', href: 'https://counterparty.io' },
]

/** Everything that is not one of the header's five, and the network's three numbers. */
export function Footer() {
  const { fiat, displayText } = useDisplayPreferences()
  const btc = useBtcPrice()
  const { xcpUsd } = useXcpPrice()
  const fee = useFeeRate()
  const { satsMode, toggleSatsMode } = useSatsMode()

  return (
    <footer className="mx-auto flex max-w-[90rem] flex-wrap items-center gap-x-6 gap-y-1 px-4 pb-16 pt-6 text-sm text-zinc-500 sm:px-6">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="flex h-10 items-center transition-colors hover:text-zinc-200">{l.label}</Link>
      ))}
      <div className="flex flex-wrap items-center gap-x-6 tabular-nums lg:ml-auto">
        <span>XCP {xcpUsd == null ? '–' : fiat(xcpUsd)}</span>
        <span>BTC {btc == null ? '–' : fiat(btc)}</span>
        <span>Fee {fee == null ? '–' : `${displayText(String(fee))} sat/vB`}</span>
        <button type="button" onClick={toggleSatsMode} className="h-10 transition-colors hover:text-zinc-200">
          Show {satsMode ? 'BTC' : 'sats'}
        </button>
      </div>
    </footer>
  )
}
