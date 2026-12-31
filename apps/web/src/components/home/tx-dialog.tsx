'use client'

import { useEffect, useRef } from 'react'
import { AssetArt, Digits } from '@/components/home/live-table'
import type { Pick } from '@/components/home/trade-state'
import { useOffers } from '@/components/home/use-offers'
import { useUsdPer } from '@/components/home/use-pick'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { age } from '@/lib/age'
import type { Expected } from '@/lib/expected-match'
import { useNow } from '@/lib/hooks/useNow'
import { useTxDetails } from '@/lib/hooks/useTxDetails'
import type { FeedRow } from '@/lib/live-feed'
import { formatAddress } from '@/utils/format-address'

const SHOWN_FILLS = 5
const LINK = 'underline-offset-4 transition-colors hover:text-zinc-50 hover:underline'

export interface Opened { row: FeedRow; expected?: Expected }

/** What a row is, as the start of a sentence that ends in an amount. */
function headline(r: FeedRow): string {
  const buying = r.tone === 'buy'
  if (r.tone === 'plain') return r.state ?? r.verb
  if (r.offer) return buying ? 'Buying' : 'Selling'
  if (r.pending) return buying ? 'Buying' : 'Selling'
  if (r.kind === 'order' && r.state !== 'Filled') return buying ? 'Wanted to buy' : 'Wanted to sell'
  return buying ? 'Bought' : 'Sold'
}

const when = (ts: number) => new Date(ts * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** One transaction, read rather than acted on. Slides up from the bottom on a phone. */
export function TxDialog({ opened: { row, expected }, pick, onUse, onClose }: { opened: Opened; pick: Pick | null; onUse: (pick: Pick) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog
      ref={ref}
      aria-label="Transaction details"
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close() }}
      className="mx-auto mt-auto mb-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-3xl bg-zinc-900 text-zinc-100 outline-none transition duration-200 backdrop:bg-black/70 starting:open:translate-y-6 starting:open:opacity-0 motion-reduce:transition-none sm:my-auto sm:w-[28rem] sm:rounded-3xl"
    >
      <Details row={row} expected={expected} pick={pick} onUse={(p) => { ref.current?.close(); onUse(p) }} onClose={() => ref.current?.close()} />
    </dialog>
  )
}

function Details({ row, expected, pick, onUse, onClose }: { row: FeedRow; expected?: Expected; pick: Pick | null; onUse: (pick: Pick) => void; onClose: () => void }) {
  const now = useNow()
  const usdPer = useUsdPer()
  const { quantity, price: readPrice, money } = useDisplayPreferences()
  const { tx, match, fills, bundle, loading, failed } = useTxDetails(row)
  const { offers } = useOffers(row.asset, row.label, null)

  const mixed = bundle.length > 1
  const each = !mixed && row.paid && row.amount ? row.paid.amount / row.amount : null
  const price = each != null && row.paid ? readPrice(each, row.paid.asset) : null
  const rate = row.paid ? usdPer[row.paid.asset] : null
  const over = !row.offer && !row.pending
  const buying = row.tone === 'buy'
  // Only a price in the same currency says anything about whether this one was a good one.
  const best = over && price ? offers.find((o) => o.verb === 'Buy' && o.price?.unit === price.unit)?.price : undefined

  // The row's own address took the trade, or wrote the offer. The other one has to be looked up.
  const pool = row.kind === 'match' && !match && (tx?.events ?? []).some((e) => e.event === 'POOL_MATCH')
  const other = row.kind === 'dispense' ? tx?.destination : match ? (match.tx0_address === row.source ? match.tx1_address : match.tx0_address) : null
  const [buyer, seller] = buying ? [row.source, other] : [other, row.source]
  const traded = row.kind === 'match' || row.kind === 'dispense'
  const total = mixed && tx ? { amount: Number(tx.btc_amount) / 1e8, asset: 'BTC' } : row.paid
  const totalUsd = total && usdPer[total.asset] != null ? money(total.amount * usdPer[total.asset]!) : null
  const hash = match ? match.tx1_hash : row.txHash

  return (
    <div className="p-5 tabular-nums sm:p-6">
      <div className="flex items-start gap-3">
        <AssetArt asset={row.asset} className="size-11 rounded-xl" size={44} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-snug tracking-tight break-words">
            {mixed ? `Bought ${bundle.length} tokens at once` : <>{headline(row)} {row.amount != null && quantity(row.amount)} {row.label}</>}
          </h2>
          <p className="text-sm text-zinc-400">
            {row.pending ? <span className="text-amber-400">Waiting for a block</span> : row.state}
            {row.timestamp ? <>, {row.pending ? `${age(row.timestamp, now)} so far` : when(row.timestamp)}</> : null}
          </p>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="-mt-1.5 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-50">
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M3.5 3.5l9 9m0-9l-9 9" /></svg>
        </button>
      </div>

      {expected && <p className="mt-4 rounded-2xl bg-zinc-800/50 px-4 py-3 text-sm text-zinc-300">{expected.why}</p>}

      {price && row.paid && (
        <div className="mt-5">
          <p className="text-2xl font-semibold tracking-tight"><Digits>{price.number}</Digits> <span className="text-base font-normal text-zinc-400">{price.unit} each</span></p>
          <p className="text-sm text-zinc-400">
            {rate != null && <>{money(each! * rate, true)} at today&apos;s rate</>}
            {best && <>{rate != null && '. '}Cheapest now is <span className="text-zinc-200">{best.number} {best.unit}</span></>}
          </p>
        </div>
      )}

      {mixed && (
        <List title="What that one payment bought">
          {bundle.map((p) => <Line key={p.asset} left={p.label} right={quantity(p.amount)} />)}
        </List>
      )}

      <dl className="mt-5 space-y-2.5">
        {total && total.amount > 0 && <Fact term={mixed ? 'Paid for all of it' : row.offer ? 'For all of it' : 'Total'}>{quantity(total.amount)} {total.asset}{totalUsd && <span className="text-zinc-400"> ({totalUsd})</span>}</Fact>}
        {traded ? (
          <>
            <Fact term="Buyer"><Party address={buyer} pool={pool} loading={loading} /></Fact>
            <Fact term="Seller"><Party address={seller} pool={pool} loading={loading} /></Fact>
          </>
        ) : row.source && <Fact term={row.kind === 'dispenser' ? 'Seller' : row.tone === 'plain' ? 'By' : buying ? 'Buyer' : 'Seller'}><Party address={row.source} /></Fact>}
      </dl>

      {fills.length > 0 && (
        <List title={row.kind === 'dispenser' ? 'Sold so far' : 'Filled by'}>
          {fills.slice(0, SHOWN_FILLS).map((f) => (
            <Line key={f.key} left={f.who ? <Party address={f.who} /> : 'Liquidity Pool'} right={<>{quantity(f.amount)} <span className="text-zinc-500">{age(f.time, now)}</span></>} />
          ))}
          {fills.length > SHOWN_FILLS && <li className="pt-1 text-sm text-zinc-500">and {fills.length >= 100 ? 'many' : fills.length - SHOWN_FILLS} more</li>}
        </List>
      )}
      {failed && <p className="mt-4 text-sm text-zinc-500">Some details could not be loaded just now.</p>}

      <div className="mt-6 flex gap-2">
        {pick && (
          <button type="button" onClick={() => onUse(pick)} className="h-12 flex-1 rounded-2xl bg-zinc-100 px-4 font-semibold text-zinc-950 transition-colors hover:bg-white">
            {mixed ? `Buy ${row.label} now` : action(row, pick)}
          </button>
        )}
        <a href={`https://www.xcp.io/tx/${hash}`} target="_blank" rel="noopener noreferrer" className="flex h-12 flex-1 items-center justify-center rounded-2xl px-4 font-medium text-zinc-300 ring-1 ring-inset ring-zinc-700 transition-colors hover:bg-zinc-800 hover:text-zinc-50">Full transaction</a>
      </div>
    </div>
  )
}

/** What the form will be set up to do, so the button never promises an old price. */
function action(row: FeedRow, { plan }: Pick): string {
  if (plan.kind === 'order') return plan.side === 'buy' ? 'Buy this' : 'Sell to them'
  if (plan.kind === 'dispenser') return 'Buy this'
  return `${plan.kind === 'swap' && plan.give === row.asset ? 'Sell' : 'Buy'} now`
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6">
      <dt className="shrink-0 text-zinc-400">{term}</dt>
      <dd className="min-w-0 truncate text-right">{children}</dd>
    </div>
  )
}

function Party({ address, pool, loading }: { address: string | null | undefined; pool?: boolean; loading?: boolean }) {
  if (!address) return <span className="text-zinc-400">{pool ? 'Liquidity Pool' : loading ? 'Looking…' : 'Not known'}</span>
  return <a href={`https://www.xcp.io/address/${address}`} target="_blank" rel="noopener noreferrer" title={address} className={LINK}>{formatAddress(address)}</a>
}

function List({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-5 border-t border-zinc-800 pt-4">
      <h3 className="text-sm text-zinc-400">{title}</h3>
      <ul className="mt-2 space-y-2">{children}</ul>
    </div>
  )
}

function Line({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  return <li className="flex items-baseline justify-between gap-6"><span className="min-w-0 truncate">{left}</span><span className="shrink-0 text-right">{right}</span></li>
}
