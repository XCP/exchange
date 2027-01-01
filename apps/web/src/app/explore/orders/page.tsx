import type { Metadata } from 'next'
import { OrdersBrowse } from '@/components/browse/orders-browse'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Orders', 'What is for sale on Counterparty, and what just sold.', '/explore/orders')

export default function Page() {
  return <OrdersBrowse />
}
