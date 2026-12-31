import { redirect } from 'next/navigation'
import { forwardTrade } from '@/lib/trade-forward'

/**
 * `/trade/BASE_QUOTE` survives only to forward its links. The slug is cut here
 * rather than by a rule in next.config because an asset's name may contain
 * underscores itself, so the boundary is the last one and not the first.
 */
export default async function Page({ params, searchParams }: { params: Promise<{ pair: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { pair } = await params
  const cut = pair.lastIndexOf('_')
  if (cut < 1) redirect(`/${encodeURIComponent(pair.toUpperCase())}`)
  const legs = [pair.slice(0, cut), pair.slice(cut + 1)]
  const search = await searchParams
  // A side or a price came from clicking one particular order, which is a price to meet.
  redirect(search.side || search.price || search.amount ? forwardTrade('limit', legs, search) : forwardTrade('swap', [legs[1], legs[0]]))
}
