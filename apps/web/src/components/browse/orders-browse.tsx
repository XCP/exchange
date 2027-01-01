'use client'

import { useCallback } from 'react'
import { Choices, Controls, PageShell } from '@/components/browse/page-shell'
import { SetsCard } from '@/components/browse/sets-card'
import { usePathname } from 'next/navigation'
import { placeIn } from '@/components/home/history-pager'
import { AllOffers, AllPast, PANEL, TabRow } from '@/components/home/live-table'
import { MORE_BUTTON } from '@/components/list-parts'
import { usePageState } from '@/lib/page-state'
import { useHistoryTotal } from '@/lib/hooks/useHistoryPage'
import type { LatestOrder } from '@/lib/hooks/useLatestOrders'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { marketTrades, openOrders, pastOrders } from '@/lib/open-offers'
import type { MarketTrade } from '@/types/trading'

const TABS = [{ id: 'open', label: 'Open' }, { id: 'matches', label: 'Matches' }, { id: 'cancelled', label: 'Cancelled' }, { id: 'expired', label: 'Expired' }]
const SIDES = [['', 'All'], ['sell', 'Selling'], ['buy', 'Buying']] as const
const SORTS = [['', 'Newest'], ['ending', 'Ending soon']] as const

/** Every order there is, open or over, in any currency. */
export function OrdersBrowse() {
  const [view, setView] = usePageState()
  const place = placeIn(view, setView)
  /** A different list starts from its first page. */
  const set = (changes: Record<string, string | null>, to?: string) => setView({ ...changes, page: null }, to)
  const collection = usePathname().split('/')[3] ?? null
  const choose = (slug: string | null) => set({}, `/explore/orders${slug ? `/${slug}` : ''}`)
  const tab = TABS.find((t) => t.id === view.tab)?.id ?? 'open'
  const side = SIDES.find(([id]) => id === view.side)?.[0] ?? ''
  const sort = SORTS.find(([id]) => id === view.sort)?.[0] ?? ''
  const height = useLatestBlock()?.height ?? null
  const params = new URLSearchParams(tab === 'matches' ? {} : { status: tab })
  if (tab === 'open') params.set('fillable', '1')
  if (collection) params.set('tag', collection)
  if (side) params.set('side', side)
  const counted = `/orders/latest?${params}`
  if (tab === 'open' && sort) params.set('sort', 'expire_index:asc')
  if (tab === 'expired') params.set('sort', 'expire_index:desc')
  const path = `/${tab === 'matches' ? 'trades' : 'orders'}/latest?${params}`
  const open = useHistoryTotal('/orders/latest?status=open&fillable=1')
  const total = useHistoryTotal(tab === 'open' ? counted : null)
  const toOpen = useCallback((orders: LatestOrder[]) => openOrders(orders, height), [height])
  /** The way out of a filter with nothing behind it. */
  const all = (collection || side) && <button type="button" onClick={() => set({ side: null }, '/explore/orders')} className={MORE_BUTTON}>Show all</button>

  return (
    <PageShell
      title="Orders"
      lead={open == null ? 'Offers to buy and sell, waiting for a taker.' : `${open.toLocaleString('en-US')} offers to buy and sell, waiting for a taker.`}
      filter
      aside={<SetsCard of="orders" counts={tab === 'open'} value={collection} onChange={choose} />}
    >
      <section aria-label="Orders" className={PANEL}>
        <TabRow label="Orders" tabs={TABS} value={tab} onChange={(id) => set({ tab: id === 'open' ? null : id })} />
        <Controls>
          <Choices label="Side" options={SIDES} value={side} onChange={(v) => set({ side: v })} />
          {tab === 'open' && <Choices label="Order" options={SORTS} value={sort} onChange={(v) => set({ sort: v })} />}
        </Controls>
        <div className="mt-2">
          {tab === 'matches' ? <AllPast<MarketTrade> key={path} place={place} what="matches" path={path} field="trades" toRows={marketTrades} kind={collection || side ? undefined : 'match'} empty="No matches" action={all} />
            : tab === 'open' ? <AllOffers<LatestOrder> key={path} place={place} what="open orders" path={path} field="orders" total={total} toRows={toOpen} kind={collection || side || sort ? undefined : 'order'} amount="Left" empty="No open orders" action={all} />
              : <AllPast<LatestOrder> key={path} place={place} what={`${tab} orders`} path={path} field="orders" toRows={pastOrders} status="Status, placed" empty={`No ${tab} orders`} action={all} />}
        </div>
      </section>
    </PageShell>
  )
}
