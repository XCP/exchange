import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/browse/page-shell'
import { Stats } from '@/components/stats/stats'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Stats', 'What trades on Counterparty, and who trades it.', '/stats', 'Counterparty stats')

export default function Page() {
  return <Suspense fallback={<PageShell title="Stats">{null}</PageShell>}><Stats /></Suspense>
}
