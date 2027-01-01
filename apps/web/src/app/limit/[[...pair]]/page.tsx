import { redirect } from 'next/navigation'
import { forwardTrade } from '@/lib/trade-forward'

/** Kept for its links; the form is on every asset's own page now. */
export default async function Page({ params, searchParams }: { params: Promise<{ pair?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(forwardTrade('limit', (await params).pair, await searchParams))
}
