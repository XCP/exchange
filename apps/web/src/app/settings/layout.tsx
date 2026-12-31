import type { Metadata } from 'next'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Settings', 'How numbers and money are shown to you.', '/settings')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
