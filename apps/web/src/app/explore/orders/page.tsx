import { Suspense } from 'react'
import { OrdersBrowse } from '@/components/browse/orders-browse'

export default function Page() {
  return <Suspense><OrdersBrowse /></Suspense>
}
