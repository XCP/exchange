import type { Metadata } from 'next'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Liquidity pools', 'Swap through Counterparty pools, or add to one and earn its fees.', '/explore/pools')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
