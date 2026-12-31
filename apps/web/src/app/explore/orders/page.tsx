import { Suspense } from 'react'
import { PageShell } from '@/components/browse/page-shell'
import { OrdersBrowse } from '@/components/browse/orders-browse'

export default function Page() {
  return <Suspense fallback={<PageShell title="Orders">{null}</PageShell>}><OrdersBrowse /></Suspense>
}
