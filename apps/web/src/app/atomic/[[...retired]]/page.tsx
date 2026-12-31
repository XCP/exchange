import Link from 'next/link'
import type { Metadata } from 'next'
import { MAIN_BUTTON, PageShell, QUIET_BUTTON } from '@/components/browse/page-shell'

export const metadata: Metadata = {
  title: 'Atomic trading retired | XCP DEX',
  description: 'Exchange atomic PSBT trading has been retired. Use DigiRare Marketplace for PSBT trading.',
  robots: { index: false, follow: true },
}

/** Keep old shared URLs useful without retaining a signing or listing surface. */
export default function RetiredAtomicPage() {
  return (
    <PageShell title="Atomic trading has been retired" lead="XCP DEX no longer offers it. DigiRare does.">
      <div className="flex gap-2 px-2">
        <a className={MAIN_BUTTON} href="https://digirare.com/">Open Marketplace</a>
        <Link className={QUIET_BUTTON} href="/">Home</Link>
      </div>
    </PageShell>
  )
}
