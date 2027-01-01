'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AssetArt } from '@/components/home/live-table'
import { useSearch } from '@/lib/hooks/useSearch'
import { searchRows } from '@/lib/search-rows'

/** Recovery search for the page that says there is nothing here. */
export function NotFoundSearch() {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const typed = query.trim()
  const { data, isLoading } = useSearch(typed)
  const rows = data && typed.length >= 2 ? searchRows(data, typed).slice(0, 8) : []
  const to = (name: string) => `/${encodeURIComponent(name)}`

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (rows[0]) router.push(to(rows[0].name)) }} className="rounded-3xl bg-zinc-900/60 p-3">
      <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search any asset" aria-label="Search any asset" className="h-14 w-full rounded-2xl bg-zinc-800 px-5 text-lg text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
      {typed.length >= 2 && (
        <ul className="mt-2">
          {rows.map((row) => (
            <li key={row.asset}>
              <Link href={to(row.name)} prefetch={false} className="flex h-14 items-center gap-3 rounded-xl px-2 transition-colors hover:bg-zinc-800">
                <AssetArt asset={row.asset} className="size-9 rounded-lg" size={36} />
                <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">{row.name}</span>
                <span className="text-sm text-zinc-500">{row.note}</span>
              </Link>
            </li>
          ))}
          {!rows.length && <li className="px-2 py-6 text-zinc-500">{isLoading ? 'Searching…' : 'No asset has that name.'}</li>}
        </ul>
      )}
    </form>
  )
}
