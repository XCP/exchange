import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/browse/page-shell'
import { Portfolio } from '@/components/portfolio/portfolio'
import { buildStaticMetadata } from '@/lib/metadata'
import { formatAddress } from '@/utils/format-address'

type Params = { params: Promise<{ address?: string[] }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const address = (await params).address?.[0]
  if (!address) return buildStaticMetadata('Portfolio', 'What any Counterparty address holds, and what it sells for.', '/portfolio')
  // Anyone's can be opened, but nobody's should be found by searching the web for it.
  return { ...buildStaticMetadata(formatAddress(address), 'What it holds, and what it sells for.', `/portfolio/${address}`, `Portfolio ${formatAddress(address)}`), robots: { index: false } }
}

export default async function Page({ params }: Params) {
  const address = (await params).address?.[0]
  return <Suspense fallback={<PageShell title="Portfolio">{null}</PageShell>}><Portfolio of={address && decodeURIComponent(address)} /></Suspense>
}
