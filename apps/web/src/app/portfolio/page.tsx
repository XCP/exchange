import { Suspense } from 'react'
import { PageShell } from '@/components/browse/page-shell'
import { Portfolio } from '@/components/portfolio/portfolio'

export default function Page() {
  return <Suspense fallback={<PageShell title="Portfolio">{null}</PageShell>}><Portfolio /></Suspense>
}
