'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { CardArt } from '@/components/home/card-art'
import { Digits, LiveDot } from '@/components/home/live-table'
import { age } from '@/lib/age'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useNow } from '@/lib/hooks/useNow'
import { useReceipt } from '@/lib/hooks/useReceipt'
import type { Outcome, Trade } from '@/lib/receipt'
import { ShowReceipt, type Sent } from '@/lib/wallet/show-receipt'

/** Where a sent trade leads, when it was made for something other than the next trade. */
export const AfterTrade = createContext<{ label: string; onClick: () => void } | null>(null)

/**
 * Puts the receipt over the form once a trade is sent. It is kept out here
 * because the form can be replaced under it: buying a seller's last one takes
 * that seller away. The form stays in place, out of reach, so nothing moves
 * and a second press can't pay twice.
 */
export function Receipts({ about, children }: { /** Picking something else to trade puts the receipt away. */ about?: number; children: ReactNode }) {
  const [sent, setSent] = useState<Sent | null>(null)
  const [was, setWas] = useState(about)
  if (was !== about) {
    setWas(about)
    setSent(null)
  }
  return (
    <ShowReceipt.Provider value={setSent}>
      <div className="grid *:col-start-1 *:row-start-1">
        <div inert={sent != null} className={`min-w-0 ${sent ? 'invisible' : ''}`}>{children}</div>
        {sent && <Receipt key={sent.txid} sent={sent} onDone={() => setSent(null)} />}
      </div>
    </ShowReceipt.Provider>
  )
}

const VERBS: Record<Trade['kind'], [now: string, done: string, failed: string]> = {
  buy: ['Buying', 'Bought', 'Didn’t buy'],
  sell: ['Selling', 'Sold', 'Didn’t sell'],
  deposit: ['Adding liquidity', 'Liquidity added', 'Liquidity not added'],
  withdraw: ['Withdrawing liquidity', 'Liquidity withdrawn', 'Liquidity not withdrawn'],
}

function ending({ state, resting }: Outcome, trade: Trade): string {
  if (state === 'open') return trade.through === 'listing' ? 'For sale' : 'Order open'
  if (state === 'part') return resting ? 'Rest still open' : trade.kind === 'sell' ? 'Rest not sold' : 'Rest not bought'
  if (state === 'done') return 'Confirmed'
  return trade.through === 'dispenser' ? 'Paid, nothing received' : 'Not accepted'
}

function Receipt({ sent: { txid, trade, at }, onDone }: { sent: Sent; onDone: () => void }) {
  const { quantity, price: readPrice } = useDisplayPreferences()
  const next = useContext(AfterTrade)
  const now = useNow()
  const outcome = useReceipt(txid, trade)
  const { state, block } = outcome
  const traded = state === 'done' || state === 'part'
  const amount = outcome.amount ?? trade.amount
  const paid = outcome.paid ?? trade.money?.amount
  const inCoin = trade.money && paid != null && ['BTC', 'XCP'].includes(trade.money.label) ? readPrice(paid, trade.money.label) : null
  const pool = trade.through === 'pool'
  const tone = trade.kind === 'sell' ? 'text-red-400' : 'text-green-400'
  return (
    <section aria-label="Receipt" className="flex min-w-0 flex-col text-center tabular-nums transition duration-300 starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none">
      <div className="flex grow flex-col items-center justify-center rounded-2xl bg-zinc-800/50 px-5 py-8">
        <CardArt asset={trade.asset} label={trade.label} natural className="max-h-40 w-28" />
        <h3 className="mt-4 max-w-full text-2xl font-semibold leading-tight tracking-[-0.02em] break-words text-zinc-50">
          <span className={pool || state === 'failed' ? '' : tone}>{VERBS[trade.kind][traded ? 1 : state === 'failed' ? 2 : 0]}</span>
          {!pool && <> {amount != null && quantity(amount)}{state === 'part' && trade.amount != null && ` of ${quantity(trade.amount)}`} {trade.label}</>}
        </h3>
        <p className="mt-1 max-w-full break-words text-zinc-400">
          {pool ? trade.label : trade.money && paid != null && <>for {inCoin ? <><Digits>{inCoin.number}</Digits> {inCoin.unit}</> : `${quantity(paid)} ${trade.money.label}`}{trade.money.each && ' each'}</>}
        </p>
        <p role="status" className="mt-5 flex min-h-6 items-center gap-2 font-medium">
          {state === 'waiting' ? <><LiveDot /><span className="text-amber-400">Waiting for a block</span></>
            : <><Mark as={state} /><span className={state === 'failed' ? 'text-red-400' : 'text-zinc-50'}>{ending(outcome, trade)}</span></>}
        </p>
        <p className="mt-0.5 min-h-5 text-sm text-zinc-400">{block != null ? `Block ${block.toLocaleString('en-US')}` : now ? `Sent ${now - at < 60 ? 'just now' : `${age(at, now)} ago`}` : ''}</p>
      </div>
      {/* Where the form's own button was. */}
      <div className="mt-3 flex gap-2">
        <a href={`https://www.xcp.io/tx/${txid}`} target="_blank" rel="noopener noreferrer" className="flex h-14 flex-1 items-center justify-center rounded-2xl font-medium text-zinc-300 ring-1 ring-inset ring-zinc-700 transition-colors hover:bg-zinc-800 hover:text-zinc-50">View</a>
        <button type="button" onClick={next ? next.onClick : onDone} className="h-14 flex-[2] rounded-2xl bg-zinc-100 text-[17px] font-semibold text-zinc-950 transition-colors hover:bg-white">{next ? next.label : pool ? 'Done' : 'New trade'}</button>
      </div>
    </section>
  )
}

const MARKS = {
  good: ['bg-green-400', 'M3.5 8.5l3 3 6-7'],
  some: ['bg-amber-400', 'M4 8h8'],
  bad: ['bg-red-400', 'M4 4l8 8m0-8l-8 8'],
} as const

function Mark({ as }: { as: Outcome['state'] }) {
  const [colour, path] = MARKS[as === 'failed' ? 'bad' : as === 'part' ? 'some' : 'good']
  return (
    <span aria-hidden className={`flex size-5 items-center justify-center rounded-full text-zinc-950 ${colour}`}>
      <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
    </span>
  )
}
