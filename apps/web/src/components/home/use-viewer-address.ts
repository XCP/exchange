import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { useHomeTrade } from '@/components/home/trade-state'
import { shortName } from '@/lib/metadata'

/**
 * Gives the asset open on the front page its own address, without leaving the
 * page: refreshing or sharing it leads to that asset's page. Opening one adds a
 * single step to the history, however many are looked at after it, so the
 * browser's Back closes the viewer.
 */
export function useViewerAddress(on: boolean) {
  const trade = useHomeTrade()
  const pathname = usePathname()
  const before = useRef(pathname)
  const label = on ? trade?.viewed?.label ?? null : null
  const close = trade?.close

  useEffect(() => {
    if (!label) return
    const path = `/${encodeURIComponent(label)}`
    if (window.location.pathname === path) return
    window.history[window.location.pathname === '/' ? 'pushState' : 'replaceState'](null, '', path)
  }, [label])

  useEffect(() => {
    if (!label) return
    const home = document.title
    document.title = `${shortName(label)} | XCP DEX`
    return () => { document.title = home }
  }, [label])

  useEffect(() => {
    const was = before.current
    before.current = pathname
    if (!on || was === pathname) return
    if (pathname === '/') close?.()
  }, [on, pathname, close])

  useEffect(() => {
    if (!on) return
    // Forward again, to an asset whose viewer has been closed: its page is what the address says.
    const arrive = () => { if (window.location.pathname !== '/' && !label) window.location.reload() }
    window.addEventListener('popstate', arrive)
    return () => window.removeEventListener('popstate', arrive)
  }, [on, label])
}
