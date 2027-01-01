import type { Metadata } from 'next'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Settings', 'Number format and currency.', '/settings')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
