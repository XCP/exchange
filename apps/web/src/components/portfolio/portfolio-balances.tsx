'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Choices, Controls, QUIET_BUTTON } from '@/components/browse/page-shell'
import { AssetArt, Digits } from '@/components/home/live-table'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { usePortfolioBalances, usePortfolioBids, type PortfolioBid } from '@/lib/hooks/usePortfolio'
import { tradeHref } from '@/lib/trade-link'
import { getQuoteRank } from '@/utils/trading-pair'

const SHOW = [['all', 'Everything'], ['wanted', 'With an offer']] as const
const STEP = 50

/**
 * The better of two offers for the same thing: the better known currency
 * first, then whichever pays more for what is held. Going by price alone would
 * put a huge price for a speck of a token above a fair one for all of it.
 */
const better = (a: PortfolioBid, b: PortfolioBid, held: number) => {
  const pays = (o: PortfolioBid) => o.price * Math.min(o.amount, held)
  return (getQuoteRank(a.quote_asset) - getQuoteRank(b.quote_asset) || pays(b) - pays(a)) <= 0 ? a : b
}

/** What a wallet holds, and what someone is offering for it right now. */
export function PortfolioBalances({ address }: { address: string }) {
  const { balances, isLoading } = usePortfolioBalances(address)
  const { bids } = usePortfolioBids(address)
  const { quantity, price } = useDisplayPreferences()
  const [show, setShow] = useState<'all' | 'wanted'>('all')
  const [most, setMost] = useState(STEP)
  const offers = useMemo(() => {
    const held = new Map(balances.map((b) => [b.asset, Number(b.quantity_normalized)]))
    const best = new Map<string, { bid: PortfolioBid; count: number }>()
    for (const bid of bids) {
      const had = best.get(bid.base_asset)
      best.set(bid.base_asset, { bid: had ? better(had.bid, bid, held.get(bid.base_asset) ?? 0) : bid, count: (had?.count ?? 0) + 1 })
    }
    return best
  }, [bids, balances])
  if (!balances.length) return <p className="px-2 py-14 text-zinc-500">{isLoading ? 'Loading…' : 'Nothing in this wallet yet.'}</p>
  const rows = show === 'wanted' ? balances.filter((b) => offers.has(b.asset)) : balances
  return (
    <>
      <Controls><Choices label="Show" options={SHOW} value={show} onChange={setShow} /></Controls>
      <div className="mt-2 hidden h-10 items-center gap-4 px-2 text-sm text-zinc-500 lg:flex"><span className="flex-1">Asset</span><span className="w-40 text-right">You have</span><span className="w-72 text-right">Best offer</span><span className="w-20" /></div>
      {!rows.length && <p className="px-2 py-14 text-zinc-500">Nobody has an open offer for anything here.</p>}
      <ul className="tabular-nums">
        {rows.slice(0, most).map((b, i) => {
          const offer = offers.get(b.asset)
          const p = offer && price(offer.bid.price, offer.bid.quote_asset)
          return (
            <li key={`${b.asset}:${i}`} className="relative flex h-15 items-center gap-3 rounded-xl px-2 transition-colors hover:bg-zinc-800/60 lg:gap-4">
              <AssetArt asset={b.asset} className="size-9 rounded-lg" size={36} />
              <Link href={`/${encodeURIComponent(b.asset)}`} className="min-w-0 flex-1 truncate font-medium text-zinc-100"><span aria-hidden className="absolute inset-0" />{b.asset}</Link>
              <span className="text-right text-zinc-100 lg:w-40">{quantity(Number(b.quantity_normalized))}</span>
              <span className="hidden w-72 text-right lg:block">{p ? <><span className="text-zinc-100"><Digits>{p.number}</Digits></span> <span className="text-zinc-500">{p.unit}{offer.count > 1 && `, of ${offer.count}`}</span></> : <span className="text-zinc-600">–</span>}</span>
              <Link href={offer ? tradeHref(b.asset, { side: 'sell', way: 'limit', against: offer.bid.quote_asset, price: String(offer.bid.price) }) : tradeHref(b.asset, { side: 'sell' })} aria-label={`Sell ${b.asset}`} className="relative flex h-10 w-16 shrink-0 sm:w-20 items-center justify-center rounded-full bg-zinc-800 font-medium text-zinc-100 transition-colors hover:bg-zinc-700">Sell</Link>
            </li>
          )
        })}
      </ul>
      {rows.length > most && <button type="button" onClick={() => setMost(most + STEP)} className={`${QUIET_BUTTON} mt-3`}>Show more</button>}
    </>
  )
}
