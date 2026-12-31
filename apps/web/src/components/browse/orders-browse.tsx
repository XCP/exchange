'use client'

import { useCallback } from 'react'
import { Choices, Controls, PageShell } from '@/components/browse/page-shell'
import { SetsCard } from '@/components/browse/sets-card'
import { AllMatches, AllOffers, AllPast, BlockClock, PANEL, TabRow } from '@/components/home/live-table'
import { useAddressQuery } from '@/lib/address-query'
import { useHistoryTotal } from '@/lib/hooks/useHistoryPage'
import type { LatestOrder } from '@/lib/hooks/useLatestOrders'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { openOrders, pastOrders } from '@/lib/open-offers'

const TABS = [{ id: 'open', label: 'Open' }, { id: 'matches', label: 'Matches' }, { id: 'cancelled', label: 'Cancelled' }, { id: 'expired', label: 'Expired' }]
/** Filled orders told the same story as matches with less in it, so links to them land there. */
const WAS: Record<string, string> = { filled: 'matches' }
const SIDES = [['', 'All'], ['sell', 'Selling'], ['buy', 'Buying']] as const
const SORTS = [['', 'Newest'], ['ending', 'Ending soon']] as const

/** Every order there is, open or over, in any currency. */
export function OrdersBrowse() {
  const [query, set] = useAddressQuery()
  const asked = query.get('tab') ?? ''
  const wanted = WAS[asked] ?? asked
  const tab = TABS.some((t) => t.id === wanted) ? wanted : 'open'
  const collection = query.get('v')
  const side = query.get('side') === 'buy' ? 'buy' : query.get('side') === 'sell' ? 'sell' : ''
  const sort = query.get('sort') === 'ending' ? 'ending' : ''
  const height = useLatestBlock()?.height ?? null
  const params = new URLSearchParams({ status: tab })
  if (collection) params.set('tag', collection)
  if (side) params.set('side', side)
  const counted = `/orders/latest?${params}`
  if (tab === 'open' && sort) params.set('sort', 'expire_index:asc')
  if (tab === 'expired') params.set('sort', 'expire_index:desc')
  const path = `/orders/latest?${params}`
  const open = useHistoryTotal('/orders/latest?status=open')
  const total = useHistoryTotal(tab === 'open' ? counted : null)
  const toOpen = useCallback((orders: LatestOrder[]) => openOrders(orders, height), [height])

  return (
    <PageShell
      title="Orders"
      lead={open == null ? 'Offers to buy and sell, waiting for a taker.' : `${open.toLocaleString('en-US')} offers to buy and sell, waiting for a taker.`}
      aside={<SetsCard of="orders" value={tab === 'matches' ? null : collection} onChange={(v) => set({ v, tab: tab === 'matches' ? null : tab === 'open' ? null : tab })} />}
    >
      <section aria-label="Orders" className={PANEL}>
        <TabRow label="Orders" tabs={TABS} value={tab} onChange={(id) => set({ tab: id === 'open' ? null : id })} />
        {tab !== 'matches' && (
          <Controls>
            <Choices label="Side" options={SIDES} value={side} onChange={(v) => set({ side: v })} />
            {tab === 'open' && <Choices label="Order" options={SORTS} value={sort} onChange={(v) => set({ sort: v })} />}
          </Controls>
        )}
        <div className="mt-2">
          {tab === 'matches' ? <AllMatches />
            : tab === 'open' ? <AllOffers<LatestOrder> key={path} what="open orders" path={path} field="orders" total={total} toRows={toOpen} kind={collection || side || sort ? undefined : 'order'} amount="Left" empty="No open orders here right now." />
              : <AllPast<LatestOrder> key={path} what={`${tab} orders`} path={path} field="orders" toRows={pastOrders} status="Status, placed" empty={`No ${tab} orders here.`} />}
        </div>
        <div className="mt-1 flex justify-end px-2"><BlockClock /></div>
      </section>
    </PageShell>
  )
}
