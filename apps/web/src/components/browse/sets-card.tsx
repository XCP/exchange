'use client'

import { useState } from 'react'
import { AssetArt, PANEL } from '@/components/home/live-table'
import { ListFoot, ShowMore } from '@/components/list-parts'
import { useTags } from '@/lib/hooks/useTags'

const FIRST = 14

/**
 * Narrows whichever list is beside it to one collection. Always in the same
 * order, by how much is open, so it stays put from tab to tab; the numbers only
 * show beside the open list, which is what they count.
 */
export function SetsCard({ of, counts, value, onChange }: { of: 'orders' | 'dispensers'; counts: boolean; value: string | null; onChange: (slug: string | null) => void }) {
  const tags = useTags()
  const [open, setOpen] = useState(false)
  const count = (t: (typeof tags)[number]) => (of === 'orders' ? t.open_orders_count : t.open_dispensers_count)
  // One with nothing open still has a past.
  const sets = tags.filter((t) => !counts || count(t) > 0 || t.slug === value).sort((a, b) => count(b) - count(a))
  const shown = open ? sets : sets.slice(0, FIRST)
  const chosen = sets.find((t) => t.slug === value)
  if (chosen && !shown.includes(chosen)) shown.push(chosen)
  const row = 'flex h-10 w-full items-center gap-3 rounded-xl px-2 text-left transition-colors hover:bg-zinc-800/60'
  const tone = (on: boolean) => (on ? 'bg-zinc-800/60 font-medium text-zinc-50' : 'text-zinc-300')
  return (
    <section aria-label="Collections" className={`max-xl:contents ${PANEL}`}>
      <h2 className="px-2 text-xl font-semibold text-zinc-100 max-xl:sr-only">Collections</h2>
      {/* A list beside the list where there is room, and a menu above it where there is not. */}
      <select aria-label="Collection" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className="h-12 w-full rounded-2xl bg-zinc-800 px-4 text-zinc-100 xl:hidden">
        <option value="">All collections</option>
        {sets.map((t) => <option key={t.slug} value={t.slug}>{t.name}{counts && ` (${count(t).toLocaleString('en-US')})`}</option>)}
      </select>
      <ul className={`mt-3 hidden min-h-[37.5rem] xl:block ${open ? 'max-h-[calc(100dvh-17rem)] overflow-y-auto overscroll-contain [scrollbar-width:thin]' : ''}`}>
        <li><button type="button" aria-pressed={!value} onClick={() => onChange(null)} className={`${row} ${tone(!value)}`}>All</button></li>
        {shown.map((t) => (
          <li key={t.slug}>
            <button type="button" aria-pressed={value === t.slug} onClick={() => onChange(value === t.slug ? null : t.slug)} className={`${row} ${tone(value === t.slug)}`}>
              <AssetArt asset={t.icon_asset ?? ''} className="size-7 rounded-md" size={28} />
              <span className="flex-1 truncate">{t.name}</span>
              {counts && <span className="text-sm tabular-nums text-zinc-500">{count(t).toLocaleString('en-US')}</span>}
            </button>
          </li>
        ))}
      </ul>
      {sets.length > FIRST && <div className="hidden xl:block"><ListFoot><ShowMore open={open} onClick={() => setOpen(!open)} /></ListFoot></div>}
    </section>
  )
}
