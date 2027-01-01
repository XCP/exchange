import type { Metadata } from 'next'
import { HomePage } from '@/components/home/home-page'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = { ...buildStaticMetadata('Trade XCP on Bitcoin', undefined, '/'), title: { absolute: 'Trade XCP on Bitcoin | XCP DEX' } }

export default function Page() {
  return <HomePage />
}
