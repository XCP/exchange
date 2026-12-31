'use client'

import { Choices, Controls, PageShell } from '@/components/browse/page-shell'
import { SetsCard } from '@/components/browse/sets-card'
import { usePathname } from 'next/navigation'
import { placeIn } from '@/components/home/history-pager'
import { AllOffers, AllPast, PANEL, TabRow } from '@/components/home/live-table'
import { MORE_BUTTON } from '@/components/list-parts'
import { usePageState } from '@/lib/page-state'
import type { LatestDispense, LatestDispenser } from '@/lib/hooks/useDispensersLatest'
import { useHistoryTotal } from '@/lib/hooks/useHistoryPage'
import { dispensePayments, openDispensers } from '@/lib/open-offers'

const TABS = [{ id: 'open', label: 'For sale' }, { id: 'sold', label: 'Sold' }]
const SORTS = [['', 'Newest'], ['price', 'Cheapest'], ['dispenses', 'Best selling']] as const

/** Everything for sale with bitcoin, and everything that has been. */
export function DispensersBrowse() {
  const [view, setView] = usePageState()
  const place = placeIn(view, setView)
  /** A different list starts from its first page. */
  const set = (changes: Record<string, string | null>, to?: string) => setView({ ...changes, page: null }, to)
  const collection = usePathname().split('/')[3] ?? null
  const choose = (slug: string | null) => set({}, `/explore/dispensers${slug ? `/${slug}` : ''}`)
  const tab = view.tab === 'sold' ? 'sold' : 'open'
  const sort = SORTS.find(([id]) => id === view.sort)?.[0] ?? ''
  const params = new URLSearchParams()
  if (collection) params.set('tag', collection)
  if (tab === 'open') params.set('status', 'open')
  const total = useHistoryTotal(tab === 'open' ? `/dispensers/latest?${params}` : null)
  const open = useHistoryTotal('/dispensers/latest?status=open')
  if (tab === 'open' && sort) params.set('sort', sort)
  const path = `/${tab === 'open' ? 'dispensers' : 'dispenses'}/latest?${params}`
  /** The way out of a collection with nothing in it. */
  const all = collection && <button type="button" onClick={() => choose(null)} className={MORE_BUTTON}>Show all</button>

  return (
    <PageShell
      title="Dispensers"
      lead={open == null ? 'Tokens for sale with bitcoin.' : `${open.toLocaleString('en-US')} sellers. Send bitcoin and the token comes back by itself.`}
      filter
      aside={<SetsCard of="dispensers" counts={tab === 'open'} value={collection} onChange={choose} />}
    >
      <section aria-label="Dispensers" className={PANEL}>
        <TabRow label="Dispensers" tabs={TABS} value={tab} onChange={(id) => set({ tab: id === 'open' ? null : id })} />
        {tab === 'open' && <Controls><Choices label="Order" options={SORTS} value={sort} onChange={(v) => set({ sort: v })} /></Controls>}
        <div className="mt-2">
          {tab === 'open'
            ? <AllOffers<LatestDispenser> key={path} place={place} what="dispensers" path={path} field="dispensers" total={total} toRows={openDispensers} kind={collection || sort ? undefined : 'dispenser'} amount="Left" worth="each" empty="No open dispensers" action={all} />
            : <AllPast<LatestDispense> key={path} place={place} what="sales" path={path} field="dispenses" toRows={dispensePayments} kind={collection ? undefined : 'dispense'} worth="each" empty="No sales yet" action={all} />}
        </div>
      </section>
    </PageShell>
  )
}
