'use client'

import { Choices, Controls, PageShell } from '@/components/browse/page-shell'
import { SetsCard } from '@/components/browse/sets-card'
import { placeIn } from '@/components/home/history-pager'
import { AllOffers, AllPast, PANEL, TabRow } from '@/components/home/live-table'
import { useAddressQuery } from '@/lib/address-query'
import type { LatestDispense, LatestDispenser } from '@/lib/hooks/useDispensersLatest'
import { useHistoryTotal } from '@/lib/hooks/useHistoryPage'
import { dispensePayments, openDispensers } from '@/lib/open-offers'

const TABS = [{ id: 'open', label: 'For sale' }, { id: 'sold', label: 'Sold' }]
const SORTS = [['', 'Newest'], ['price', 'Cheapest'], ['dispenses', 'Best selling']] as const

/** Everything for sale with bitcoin, and everything that has been. */
export function DispensersBrowse() {
  const [query, setQuery] = useAddressQuery()
  const place = placeIn(query, setQuery)
  /** A different list starts from its first page. */
  const set = (changes: Record<string, string | null>) => setQuery({ ...changes, page: null })
  const tab = query.get('tab') === 'sold' ? 'sold' : 'open'
  const collection = query.get('v')
  const sort = SORTS.find(([id]) => id === query.get('sort'))?.[0] ?? ''
  const params = new URLSearchParams()
  if (collection) params.set('tag', collection)
  if (tab === 'open') params.set('status', 'open')
  const total = useHistoryTotal(tab === 'open' ? `/dispensers/latest?${params}` : null)
  const open = useHistoryTotal('/dispensers/latest?status=open')
  if (tab === 'open' && sort) params.set('sort', sort)
  const path = `/${tab === 'open' ? 'dispensers' : 'dispenses'}/latest?${params}`

  return (
    <PageShell
      title="Dispensers"
      lead={open == null ? 'Tokens for sale with bitcoin.' : `${open.toLocaleString('en-US')} sellers. Send bitcoin and the token comes back by itself.`}
      filter
      aside={<SetsCard of="dispensers" counts={tab === 'open'} value={collection} onChange={(v) => set({ v })} />}
    >
      <section aria-label="Dispensers" className={PANEL}>
        <TabRow label="Dispensers" tabs={TABS} value={tab} onChange={(id) => set({ tab: id === 'open' ? null : id })} />
        {tab === 'open' && <Controls><Choices label="Order" options={SORTS} value={sort} onChange={(v) => set({ sort: v })} /></Controls>}
        <div className="mt-2">
          {tab === 'open'
            ? <AllOffers<LatestDispenser> key={path} place={place} what="dispensers" path={path} field="dispensers" total={total} toRows={openDispensers} kind={collection || sort ? undefined : 'dispenser'} amount="Left" worth="each" empty="No open dispensers here right now." />
            : <AllPast<LatestDispense> key={path} place={place} what="sales" path={path} field="dispenses" toRows={dispensePayments} kind={collection ? undefined : 'dispense'} worth="each" empty="Nothing sold here yet." />}
        </div>
      </section>
    </PageShell>
  )
}
