import { Hero } from '@/components/home/hero'
import { LiveActivity } from '@/components/home/live-table'
import { SellWall } from '@/components/home/sell-wall'
import { HomeTradeProvider } from '@/components/home/trade-state'

/**
 * Say what this is and let someone trade; then the part regulars come for:
 * what just happened, beside what XCP and PEPECASH are selling for. Pairs
 * live under Explore. Picking anything in the lists sets the form up above them.
 */
export function HomePage() {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
      <HomeTradeProvider>
      <Hero />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <LiveActivity />
        <SellWall />
      </div>
      </HomeTradeProvider>
    </main>
  )
}
