import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'

type Changes = Record<string, string | null>
const CHANGED = 'page-state'

function listen(heard: () => void) {
  const on = [CHANGED, 'popstate', 'hashchange']
  on.forEach((e) => window.addEventListener(e, heard))
  return () => on.forEach((e) => window.removeEventListener(e, heard))
}

/** What lists used to be called in links, from when they were part of the address. */
const RENAMED: Record<string, string> = { filled: 'matches', trades: 'matches', closed: 'expired', utxos: 'attached' }

/** The tab a link asks for. */
function asked(): string | null {
  const name = window.location.hash.slice(1) || new URLSearchParams(window.location.search).get('tab')
  return name && (RENAMED[name] ?? name)
}

/** What is kept for a page, as text; nothing at all is an empty object. */
function read(path: string): string {
  const view = window.history.state?.view
  // While one page gives way to the next, the entry is still the last one's.
  if (view?.path === path) return view.values
  const tab = asked()
  return tab ? JSON.stringify({ tab }) : '{}'
}

/**
 * How a page has been left set up: its tab, order and place. It is kept with
 * the page's entry in the browser's history, so Back and a refresh find it as
 * it was, and never in the address. A link can still open one tab by name, as
 * in /explore/orders#matches, which is then taken out of the address.
 *
 * `to` moves to another address, as a new step to come Back from.
 */
export function usePageState(): [Record<string, string>, (changes: Changes, to?: string) => void] {
  const path = usePathname()
  const kept = useSyncExternalStore(listen, () => read(path), () => '{}')
  const values = useMemo(() => JSON.parse(kept) as Record<string, string>, [kept])
  useEffect(() => {
    const url = new URL(window.location.href)
    // Older links: a collection is now a page of its own, and a tab is not in the address.
    url.searchParams.delete('v')
    url.searchParams.delete('tab')
    url.hash = ''
    if (url.href === window.location.href || url.pathname !== path) return
    window.history.replaceState({ ...window.history.state, view: { path, values: read(path) } }, '', url)
    window.dispatchEvent(new Event(CHANGED))
  }, [path, kept])
  return [values, (changes, to) => {
    const next = { ...values, ...changes }
    for (const name of Object.keys(next)) if (!next[name]) delete next[name]
    const view = { path: to ?? path, values: JSON.stringify(next) }
    if (to && to !== path) window.history.pushState({ view }, '', to)
    else window.history.replaceState({ ...window.history.state, view }, '', window.location.pathname + window.location.search)
    window.dispatchEvent(new Event(CHANGED))
  }]
}
