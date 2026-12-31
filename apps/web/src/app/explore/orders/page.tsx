import type { Metadata } from 'next'
import { OrdersBrowse } from '@/components/browse/orders-browse'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Orders', 'Every open order on the Counterparty DEX, and what has traded.', '/explore/orders')

export default function Page() {
  return <OrdersBrowse />
}
