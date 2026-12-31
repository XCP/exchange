'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

/**
 * The header's navigation: the five things people come here to do.
 * Mempool, launches, stats and settings live in the footer.
 *
 * `match` lists every route that lights an entry up, so /limit still reads as
 * part of Swap and /positions as part of nothing.
 */
const NAV = [
  { label: 'Swap', href: '/swap', match: ['/swap', '/limit', '/liquidity'] },
  { label: 'Buy', href: '/buy', match: ['/buy'] },
  { label: 'Sell', href: '/sell', match: ['/sell'] },
  { label: 'Pools', href: '/explore/pools', match: ['/explore/pools', '/pool'] },
  { label: 'Explore', href: '/explore/markets', match: ['/explore/markets', '/explore/assets', '/explore/orders', '/explore/dispensers'] },
] as const

/** Exact match, or a child route — never a bare prefix, so /dispense would
 *  not light up /dispensers. */
function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function TopNav() {
  const pathname = usePathname()

  const link = (active: boolean) =>
    `flex h-11 items-center gap-1.5 text-[15px] font-medium transition-colors hover:text-zinc-100 ${active ? 'text-zinc-100' : 'text-zinc-400'}`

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
