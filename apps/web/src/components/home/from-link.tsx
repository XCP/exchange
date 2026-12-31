'use client'

import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { useHomeTrade } from '@/components/home/trade-state'
import { planFromLink } from '@/lib/trade-link'

/** Sets the form up as the page's address asks, for links to one particular trade. */
export function FromLink({ asset, label }: { asset: string; label: string }) {
  const query = useSearchParams()
  const choose = useHomeTrade()?.choose
  useEffect(() => {
    const plan = planFromLink(query, asset, label)
    if (plan) choose?.({ key: `link:${query}`, plan, summary: '' })
    // The label can arrive after the page does, and is no reason to set the form up again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, asset, choose])
  return null
}
