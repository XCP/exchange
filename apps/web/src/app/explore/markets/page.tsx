import { Suspense } from 'react'
import { PageShell } from '@/components/browse/page-shell'
import { MarketsBrowse } from '@/components/browse/markets-browse'

export default function Page() {
  return <Suspense fallback={<PageShell title="Markets">{null}</PageShell>}><MarketsBrowse /></Suspense>
}
