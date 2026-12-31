import { Suspense } from 'react'
import { PageShell } from '@/components/browse/page-shell'
import { PoolsBrowse } from '@/components/browse/pools-browse'

export default function Page() {
  return <Suspense fallback={<PageShell title="Pools">{null}</PageShell>}><PoolsBrowse /></Suspense>
}
