import { HomeTrade } from '@/components/home/home-trade'
import { LiveActivity } from '@/components/home/live-table'
import { NetworkLine } from '@/components/home/network-line'
import { SellWall } from '@/components/home/sell-wall'

/**
 * Say what this is and let someone trade; then the part regulars come for:
 * what just happened, beside what XCP and PEPECASH are selling for. Pairs
 * live under Explore.
 */
export function HomePage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
      <div className="grid grid-cols-1 items-center gap-x-16 gap-y-10 pb-14 pt-8 sm:pt-12 lg:grid-cols-[minmax(0,1fr)_27rem] lg:pb-16">
        <div>
          <h1 className="text-balance text-[2.75rem] font-semibold leading-[1.02] tracking-[-0.035em] text-zinc-50 sm:text-6xl">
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
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <LiveActivity />
        <SellWall />
      </div>
    </main>
  )
}
