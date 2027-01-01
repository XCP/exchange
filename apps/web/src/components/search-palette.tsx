'use client'

import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Dialog as D } from 'radix-ui'
import { AssetArt } from '@/components/home/live-table'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useMarkets } from '@/lib/hooks/useMarkets'
import { isAddress, readAddress } from '@/lib/address'
import { useSearch } from '@/lib/hooks/useSearch'
import { formatAddress } from '@/utils/format-address'
import { searchRows, type FoundAsset } from '@/lib/search-rows'

/** Find any asset by name, from anywhere: click it, press `/`, or Ctrl/Cmd-K. */
export function SearchPalette() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  /** Enter was pressed for this before its results were in. */
  const [entered, setEntered] = useState<string | null>(null)
  const { price } = useDisplayPreferences()
  // No asset has a space in its name, though people type them.
  const wanted = query.replace(/\s+/g, '')
  const typed = readAddress(query)
  const address = isAddress(typed) ? typed : null
  const { data, isLoading } = useSearch(address ? '' : wanted)
  // With an empty box, offer what is trading rather than a blank panel.
  const { markets } = useMarkets({ timeframe: '24h', limit: 8 })
  const browsing = wanted.length < 2

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen(true)
        return
      }
      // `/` is a printable character, so it yields wherever someone could be typing.
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el?.isContentEditable || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return
      e.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const rows = useMemo<FoundAsset[]>(() => {
    if (!browsing) return data ? searchRows(data, wanted) : []
    const seen = new Set<string>()
    return markets.filter((m) => !seen.has(m.base_asset) && seen.add(m.base_asset)).map((m) => ({
      asset: m.base_asset, name: m.base_asset_longname ?? m.base_asset, note: '', last: m.last_price == null ? null : { price: m.last_price, unit: m.quote_asset },
    }))
  }, [browsing, data, markets, wanted])

  const change = (o: boolean) => {
    setOpen(o)
    if (!o) { setQuery(''); setCursor(0); setEntered(null) }
  }
  const go = (row: FoundAsset) => {
    change(false)
    router.push(`/${encodeURIComponent(row.name)}`)
  }
  const pick = () => {
    if (address) {
      change(false)
      router.push(`/portfolio/${address}`)
      return
    }
    if (rows[cursor]) go(rows[cursor])
    // Not everything with a page can be searched for, so a full name goes straight to it.
    else if (/\.|^A\d+$/i.test(wanted)) go({ asset: wanted, name: wanted, note: '', last: null })
  }
  // What is listed while loading belongs to the letters before, so the choice waits for its own.
  const arrive = useEffectEvent(pick)
  useEffect(() => {
    if (!entered || entered !== wanted || isLoading) return
    const soon = setTimeout(() => arrive(), 0)
    return () => clearTimeout(soon)
  }, [entered, wanted, isLoading])
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      e.preventDefault()
      if (rows.length) setCursor((c) => (c + step + rows.length) % rows.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (isLoading && !browsing && !address) setEntered(wanted)
      else pick()
    }
  }

  return (
    <D.Root open={open} onOpenChange={change}>
      <D.Trigger asChild>
        <button type="button" aria-label="Search" className="flex h-11 w-11 min-w-0 items-center justify-center gap-2.5 rounded-full bg-zinc-900 text-left text-[15px] text-zinc-500 transition-colors hover:bg-zinc-800 lg:w-full lg:max-w-sm lg:justify-start lg:px-4">
          <SearchIcon className="size-4 shrink-0" />
          <span className="hidden min-w-0 flex-1 truncate lg:block">Search any asset</span>
          <kbd className="hidden shrink-0 rounded border border-zinc-700 px-1.5 py-px font-sans text-xs text-zinc-500 lg:block">/</kbd>
        </button>
      </D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/75" />
        <D.Content className="fixed left-1/2 top-[8vh] z-50 flex max-h-[80vh] w-[min(94vw,38rem)] -translate-x-1/2 flex-col overflow-hidden rounded-3xl bg-zinc-900 p-3 shadow-2xl shadow-black/60 focus:outline-none">
          <D.Title className="sr-only">Search</D.Title>
          <D.Description className="sr-only">Find an asset by name.</D.Description>
          <div className="flex h-14 shrink-0 items-center gap-3 rounded-2xl bg-zinc-800 px-4">
            <SearchIcon className="size-5 shrink-0 text-zinc-500" />
            <input
              autoFocus
              value={query}
              onChange={(e) => { setQuery(e.target.value); setCursor(0) }}
              onKeyDown={onKeyDown}
              placeholder="Asset or address"
              aria-label="Search any asset or address"
              className="min-w-0 flex-1 bg-transparent text-lg text-zinc-100 outline-none placeholder:text-zinc-500"
            />
          </div>
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
            {browsing && rows.length > 0 && <p className="px-2 py-2 text-sm text-zinc-500">Traded today</p>}
            <ul>
              {rows.map((row, i) => {
                const last = row.last && price(row.last.price, row.last.unit)
                return (
                  <li key={row.asset}>
                    <button type="button" onMouseEnter={() => setCursor(i)} onClick={() => go(row)} className={`flex h-14 w-full items-center gap-3 rounded-xl px-2 text-left ${i === cursor ? 'bg-zinc-800' : ''}`}>
                      <AssetArt asset={row.asset} className="size-9 rounded-lg" size={36} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-zinc-100">{row.name}</span>
                        {row.note && <span className="block truncate text-sm text-zinc-500">{row.note}</span>}
                      </span>
                      {last && <span className="shrink-0 tabular-nums text-zinc-300">{last.number} <span className="text-zinc-500">{last.unit}</span></span>}
                    </button>
                  </li>
                )
              })}
            </ul>
            {address && <button type="button" onClick={pick} className="flex h-14 w-full items-center justify-between gap-3 rounded-xl bg-zinc-800 px-4 text-left"><span className="font-medium text-zinc-100">{formatAddress(address)}</span><span className="text-zinc-400">Portfolio</span></button>}
            {!rows.length && !address && <p className="px-2 py-10 text-center text-zinc-500">{isLoading || browsing ? 'Searching…' : `Nothing matches “${query.trim()}”`}</p>}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

function SearchIcon({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="none" className={className}>
      <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}
