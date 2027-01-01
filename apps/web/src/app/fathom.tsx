'use client'

import { load, trackPageview } from 'fathom-client'
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

/** Counts pages by their address alone. What a link carries after it says how it was followed, not which page it is. */
export function FathomAnalytics() {
  const pathname = usePathname()

  useEffect(() => {
    // Only the real site: development and previews were counted as visitors.
    load('PCGNEFYI', { auto: false, includedDomains: ['xcpdex.com', 'www.xcpdex.com'] })
  }, [])

  useEffect(() => {
    if (!pathname) return

    trackPageview({
      // Whose portfolio it is stays out of the numbers.
      url: pathname.replace(/^\/portfolio\/.+/, '/portfolio/address'),
      referrer: document.referrer,
    })
  }, [pathname])

  return null
}
