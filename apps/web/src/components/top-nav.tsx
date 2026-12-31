'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useWallet } from '@/lib/wallet/wallet-context'

/**
 * The header's navigation: the lists people come back for. Trading itself is on
 * the first page and on every asset's own, so it needs no entry here.
 */
const NAV = [
  { label: 'Buy XCP', href: '/XCP', match: ['/XCP'] },
  { label: 'Orders', href: '/explore/orders', match: ['/explore/orders'] },
  { label: 'Dispensers', href: '/explore/dispensers', match: ['/explore/dispensers'] },
  { label: 'Markets', href: '/explore/markets', match: ['/explore/markets'] },
  { label: 'Pools', href: '/explore/pools', match: ['/explore/pools', '/pool', '/liquidity'] },
] as const

/** Exact match, or a child route — never a bare prefix, so /dispense would
 *  not light up /dispensers. */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function TopNav() {
  const pathname = usePathname()
  const { status } = useWallet()

  const link = (active: boolean) =>
    `flex h-11 shrink-0 items-center gap-1.5 text-[15px] font-medium transition-colors hover:text-zinc-100 ${active ? 'text-zinc-100' : 'text-zinc-400'}`

  return (
    <nav className="flex items-center gap-5 sm:gap-7">
      {NAV.map((entry) => (
        <Link key={entry.href} href={entry.href} className={link(entry.match.some((m) => isActive(pathname, m)))}>
          {entry.label}
        </Link>
      ))}
      {status === 'connected' && <Link href="/portfolio" className={link(isActive(pathname, '/portfolio'))}>Portfolio</Link>}
    </nav>
  )
}
