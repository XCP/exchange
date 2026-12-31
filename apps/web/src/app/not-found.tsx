import type { Metadata } from 'next'
import Link from 'next/link'
import { PageShell, QUIET_BUTTON } from '@/components/browse/page-shell'
import { NotFoundSearch } from '@/components/not-found-search'

export const metadata: Metadata = {
  title: 'Not found',
  robots: { index: false, follow: true },
}

const PLACES = [['Home', '/'], ['Orders', '/explore/orders'], ['Dispensers', '/explore/dispensers'], ['Markets', '/explore/markets'], ['Pools', '/explore/pools']] as const

/** Reached mostly by a mistyped asset name, so it leads with a search rather than an apology. */
export default function NotFound() {
  return (
    <PageShell title="Nothing here" lead="No asset or page has that name. Search for the one you were after.">
      <div className="max-w-2xl">
        <NotFoundSearch />
        <div className="mt-6 flex flex-wrap gap-2">{PLACES.map(([label, href]) => <Link key={href} href={href} className={QUIET_BUTTON}>{label}</Link>)}</div>
      </div>
    </PageShell>
  )
}
