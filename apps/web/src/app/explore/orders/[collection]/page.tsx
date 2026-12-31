import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { OrdersBrowse } from '@/components/browse/orders-browse'
import { fetchCollections } from '@/lib/api/server'
import { buildStaticMetadata } from '@/lib/metadata'

interface Props { params: Promise<{ collection: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { collection } = await params
  const name = (await fetchCollections())?.find((c) => c.slug === collection)?.name ?? collection
  return buildStaticMetadata(`${name} Orders`, `Orders for ${name} on Counterparty.`, `/explore/orders/${collection}`)
}

export default async function Page({ params }: Props) {
  const { collection } = await params
  const all = await fetchCollections()
  // Not knowing the collections is no reason to turn anyone away.
  if (all && !all.some((c) => c.slug === collection)) notFound()
  return <OrdersBrowse />
}
