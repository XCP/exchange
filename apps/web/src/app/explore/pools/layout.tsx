import type { Metadata } from 'next'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Liquidity pools', 'Swap tokens, or add some and earn the fees.', '/explore/pools')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
