'use client'

import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { useHomeTrade } from '@/components/home/trade-state'
import { planFromLink, withoutTrade } from '@/lib/trade-link'

/** Sets the form up as the page's address asks, for links to one particular trade, then leaves the address plain. */
export function FromLink({ asset, label }: { asset: string; label: string }) {
  const query = useSearchParams()
  const choose = useHomeTrade()?.choose
  useEffect(() => {
    const plan = planFromLink(query, asset, label)
    if (!plan || !choose) return
    choose({ key: `link:${query}`, plan, summary: '' })
    window.history.replaceState(null, '', withoutTrade(window.location.href))
    // The label can arrive after the page does, and is no reason to set the form up again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, asset, choose])
  return null
}
