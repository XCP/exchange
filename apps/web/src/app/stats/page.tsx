import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/browse/page-shell'
import { Stats } from '@/components/stats/stats'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Stats', 'Volume, trades, top assets, collections and traders on Counterparty since 2014.', '/stats')

export default function Page() {
  return <Suspense fallback={<PageShell title="Stats">{null}</PageShell>}><Stats /></Suspense>
}
