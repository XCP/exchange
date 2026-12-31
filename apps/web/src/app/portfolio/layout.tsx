import type { Metadata } from 'next'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Portfolio', 'Your balances, open orders, dispensers and pools.', '/portfolio')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
