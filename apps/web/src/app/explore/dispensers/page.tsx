import { Suspense } from 'react'
import { PageShell } from '@/components/browse/page-shell'
import { DispensersBrowse } from '@/components/browse/dispensers-browse'

export default function Page() {
  return <Suspense fallback={<PageShell title="Dispensers">{null}</PageShell>}><DispensersBrowse /></Suspense>
}
