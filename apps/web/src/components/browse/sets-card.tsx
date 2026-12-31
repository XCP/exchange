'use client'

import { useState } from 'react'
import { PANEL } from '@/components/home/live-table'
import { useTags } from '@/lib/hooks/useTags'

const FIRST = 14

/** Narrows the list beside it to one collection, busiest first. */
export function SetsCard({ of, value, onChange }: { of: 'orders' | 'dispensers'; value: string | null; onChange: (slug: string | null) => void }) {
  const tags = useTags()
  const [open, setOpen] = useState(false)
  const count = (t: (typeof tags)[number]) => (of === 'orders' ? t.open_orders_count : t.open_dispensers_count)
  const sets = tags.filter((t) => count(t) > 0 || t.slug === value).sort((a, b) => count(b) - count(a))
  const shown = open ? sets : sets.slice(0, FIRST)
  const chosen = sets.find((t) => t.slug === value)
  if (chosen && !shown.includes(chosen)) shown.push(chosen)
  const row = 'flex h-10 w-full items-center justify-between gap-3 rounded-xl px-2 text-left transition-colors hover:bg-zinc-800/60'
  return (
    <section aria-label="Collections" className={PANEL}>
      <h2 className="px-2 text-xl font-semibold text-zinc-100">Collections</h2>
      {/* A list beside the list where there is room, and a menu above it where there is not. */}
      <select aria-label="Collection" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className="mt-3 h-12 w-full rounded-2xl bg-zinc-800 px-4 text-zinc-100 xl:hidden">
        <option value="">Every collection</option>
        {sets.map((t) => <option key={t.slug} value={t.slug}>{t.name} ({count(t).toLocaleString('en-US')})</option>)}
      </select>
      <ul className="mt-3 hidden min-h-[37.5rem] xl:block">
        <li><button type="button" aria-pressed={!value} onClick={() => onChange(null)} className={`${row} ${value ? 'text-zinc-300' : 'bg-zinc-800/60 font-medium text-zinc-50'}`}>Everything</button></li>
        {shown.map((t) => (
          <li key={t.slug}>
            <button type="button" aria-pressed={value === t.slug} onClick={() => onChange(value === t.slug ? null : t.slug)} className={`${row} ${value === t.slug ? 'bg-zinc-800/60 font-medium text-zinc-50' : 'text-zinc-300'}`}>
              <span className="truncate">{t.name}</span>
              <span className="text-sm tabular-nums text-zinc-500">{count(t).toLocaleString('en-US')}</span>
            </button>
          </li>
        ))}
      </ul>
      {sets.length > FIRST && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-2 hidden h-11 w-full items-center justify-center rounded-full bg-zinc-800 font-semibold text-zinc-100 transition-colors hover:bg-zinc-700 xl:flex">{open ? 'Show less' : `All ${sets.length} collections`}</button>}
    </section>
  )
}
