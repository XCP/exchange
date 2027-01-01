'use client'

import Link from 'next/link'
import { MAIN_BUTTON, PageShell, QUIET_BUTTON } from '@/components/browse/page-shell'
import { YourPools } from '@/components/browse/your-pools'
import { OwnOffers, PANEL, TabRow } from '@/components/home/live-table'
import { FindAddress } from '@/components/portfolio/find-address'
import { PortfolioActivity } from '@/components/portfolio/portfolio-activity'
import { PortfolioAttached } from '@/components/portfolio/portfolio-attached'
import { PortfolioBalances } from '@/components/portfolio/portfolio-balances'
import { PortfolioSummary } from '@/components/portfolio/portfolio-summary'
import { isAddress } from '@/lib/address'
import { usePageState } from '@/lib/page-state'
import { useConnectFlow } from '@/lib/wallet/useConnectFlow'
import { useWallet } from '@/lib/wallet/wallet-context'
import { formatAddress } from '@/utils/format-address'

const TABS = [
  { id: 'balances', label: 'Balances' }, { id: 'orders', label: 'Orders' }, { id: 'dispensers', label: 'Dispensers' },
  { id: 'pools', label: 'Pools' }, { id: 'attached', label: 'Attached' }, { id: 'activity', label: 'Activity' },
]

/** Everything one address has here: what it holds, what it has on offer, and what it has done. Anyone's can be looked at; only your own can be acted on. */
export function Portfolio({ of }: { of?: string }) {
  const { status, address: connected } = useWallet()
  const [view, set] = usePageState()
  const wallet = useConnectFlow()
  const own = status === 'connected' ? connected : null
  const address = of ?? own
  const mine = address != null && address === own
  if (!address || !isAddress(address)) {
    return (
      <PageShell
        title="Portfolio" lead={address ? 'That is not a Bitcoin address.' : 'Balances, orders, dispensers and pools, yours or anyone’s.'}
        action={<div className="flex w-full flex-wrap items-start gap-3 sm:w-auto"><FindAddress />{!own && <button type="button" onClick={wallet.start} disabled={wallet.connecting} className={MAIN_BUTTON}>{wallet.connecting ? 'Connecting…' : 'Connect wallet'}</button>}</div>}
      >
        {wallet.connectError && <p className="px-2 text-amber-300">{wallet.connectError}</p>}
        {wallet.walletModal}
      </PageShell>
    )
  }
  const tab = TABS.find((t) => t.id === view.tab)?.id ?? TABS[0].id
  return (
    <PageShell
      title={of && !mine ? formatAddress(address) : 'Portfolio'}
      lead={<>{mine ? <>{formatAddress(address)} · </> : ''}<a href={`https://www.xcp.io/address/${address}`} target="_blank" rel="noopener noreferrer" title={address} className="underline-offset-4 hover:text-zinc-100 hover:underline">View on XCP.io</a></>}
      action={<div className="flex w-full flex-wrap items-start gap-3 sm:w-auto"><FindAddress />{own && !mine && <Link href="/portfolio" className={`${QUIET_BUTTON} h-12`}>Yours</Link>}</div>}
    >
      <div className="space-y-4">
      <PortfolioSummary key={address} address={address} />
      <section aria-label="Portfolio" className={`min-h-96 ${PANEL}`}>
        <TabRow label="Portfolio" tabs={TABS} value={tab} onChange={(id) => set({ tab: id === TABS[0].id ? null : id })} />
        <div className="mt-3" key={address}>
          {tab === 'balances' && <PortfolioBalances address={address} mine={mine} />}
          {tab === 'orders' && <OwnOffers kind="order" address={address} />}
          {tab === 'dispensers' && <OwnOffers kind="dispenser" address={address} />}
          {tab === 'pools' && <YourPools address={address} mine={mine} />}
          {tab === 'attached' && <PortfolioAttached address={address} mine={mine} />}
          {tab === 'activity' && <PortfolioActivity address={address} />}
        </div>
      </section>
      </div>
    </PageShell>
  )
}
