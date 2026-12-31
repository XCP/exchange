import { usePathname, useSearchParams } from 'next/navigation'

/** One choice kept in the page's address, so a filtered list can be shared and the back button undoes it. */
export function useAddressQuery(): [URLSearchParams, (changes: Record<string, string | null>) => void] {
  const path = usePathname()
  const query = new URLSearchParams(useSearchParams().toString())
  return [query, (changes) => {
    for (const [name, value] of Object.entries(changes)) {
      if (value) query.set(name, value)
      else query.delete(name)
    }
    // The router would fetch the page again; only its address has changed.
    window.history.pushState(null, '', query.size ? `${path}?${query}` : path)
  }]
}
