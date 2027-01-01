import type { Metadata } from 'next'
import { DispensersBrowse } from '@/components/browse/dispensers-browse'
import { buildStaticMetadata } from '@/lib/metadata'

export const metadata: Metadata = buildStaticMetadata('Dispensers', 'Send bitcoin, get the token.', '/explore/dispensers')

export default function Page() {
  return <DispensersBrowse />
}
