'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

/**
 * The header's navigation: the lists people come back for. Trading itself is on
 * the first page and on every asset's own, so it needs no entry here.
 */
const NAV = [
  { label: 'Orders', href: '/explore/orders', match: ['/explore/orders'] },
  { label: 'Dispensers', href: '/explore/dispensers', match: ['/explore/dispensers'] },
  { label: 'Pools', href: '/explore/pools', match: ['/explore/pools', '/pool', '/liquidity'] },
  { label: 'Stats', href: '/stats', match: ['/stats'] },
] as const

/** Exact match, or a child route — never a bare prefix, so /dispense would
 *  not light up /dispensers. */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function TopNav() {
  const pathname = usePathname()

  const link = (active: boolean) =>
    `flex h-11 shrink-0 items-center gap-1.5 text-[15px] font-medium transition-colors hover:text-zinc-100 ${active ? 'text-zinc-100' : 'text-zinc-400'}`

  return (
    <nav className="flex items-center gap-5 sm:gap-7">
      {NAV.map((entry) => (
        <Link key={entry.href} href={entry.href} className={link(entry.match.some((m) => isActive(pathname, m)))}>
          {entry.label}
        </Link>
      ))}
    </nav>
  )
}
