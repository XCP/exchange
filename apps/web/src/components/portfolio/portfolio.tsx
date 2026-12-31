'use client'

import { useSearchParams } from 'next/navigation'
import { MAIN_BUTTON, PageShell } from '@/components/browse/page-shell'
import { YourPools } from '@/components/browse/your-pools'
import { OwnOffers, PANEL, TabRow } from '@/components/home/live-table'
import { PortfolioActivity } from '@/components/portfolio/portfolio-activity'
import { PortfolioBalances } from '@/components/portfolio/portfolio-balances'
import { PortfolioUtxos } from '@/components/portfolio/portfolio-utxos'
import { usePageState } from '@/lib/page-state'
import { useConnectFlow } from '@/lib/wallet/useConnectFlow'
import { useWallet } from '@/lib/wallet/wallet-context'
import { formatAddress } from '@/utils/format-address'

const TABS = [
  { id: 'balances', label: 'Balances' }, { id: 'orders', label: 'Orders' }, { id: 'dispensers', label: 'Dispensers' },
  { id: 'pools', label: 'Pools' }, { id: 'utxos', label: 'UTXOs' }, { id: 'activity', label: 'Activity' },
]

/** Everything one wallet has here: what it holds, what it has on offer, and what it has done. */
export function Portfolio() {
  const { status, address: connected } = useWallet()
  const [view, set] = usePageState()
  const query = useSearchParams()
  const wallet = useConnectFlow()
  // While building, `?peek=` shows any address's page without its wallet. Production builds drop this.
  const peek = process.env.NODE_ENV === 'development' ? query.get('peek') : null
  const address = peek ?? (status === 'connected' ? connected : null)
  if (!address) {
    return (
      <PageShell title="Portfolio" lead="Your balances, orders, dispensers and pools in one place." action={<button type="button" onClick={wallet.start} disabled={wallet.connecting} className={MAIN_BUTTON}>{wallet.connecting ? 'Connecting…' : 'Connect wallet'}</button>}>
        {wallet.connectError && <p className="px-2 text-amber-300">{wallet.connectError}</p>}
        {wallet.walletModal}
      </PageShell>
    )
  }
  const tab = TABS.find((t) => t.id === view.tab)?.id ?? TABS[0].id
  return (
    <PageShell title="Portfolio" lead={<a href={`https://www.xcp.io/address/${address}`} target="_blank" rel="noopener noreferrer" title={address} className="underline-offset-4 hover:text-zinc-100 hover:underline">{formatAddress(address)}</a>}>
      <section aria-label="Portfolio" className={`min-h-96 ${PANEL}`}>
        <TabRow label="Portfolio" tabs={TABS} value={tab} onChange={(id) => set({ tab: id === TABS[0].id ? null : id })} />
        <div className="mt-3">
          {tab === 'balances' && <PortfolioBalances address={address} />}
          {tab === 'orders' && <OwnOffers kind="order" address={address} />}
          {tab === 'dispensers' && <OwnOffers kind="dispenser" address={address} />}
          {tab === 'pools' && <YourPools address={address} />}
          {tab === 'utxos' && <PortfolioUtxos address={address} />}
          {tab === 'activity' && <PortfolioActivity address={address} />}
        </div>
      </section>
    </PageShell>
  )
}
