import { HomeTrade } from '@/components/home/home-trade'
import { LiveTable } from '@/components/home/live-table'
import { NetworkLine } from '@/components/home/network-line'

/** Say what this is, let someone trade, then show that it is alive. Nothing else. */
export function HomePage() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <div className="grid grid-cols-1 items-center gap-x-16 gap-y-10 pb-16 pt-10 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_28rem] lg:pb-24 lg:pt-20">
        <div>
          <h1 className="text-balance text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.035em] text-zinc-50 sm:text-6xl lg:text-7xl">
            Trade XCP on Bitcoin
          </h1>
          <p className="mt-5 text-lg text-zinc-400">
            The Counterparty decentralized exchange.
            <br />
            Established 2014.
          </p>
          <NetworkLine />
        </div>
        <HomeTrade />
      </div>
      <LiveTable />
    </main>
  )
}
