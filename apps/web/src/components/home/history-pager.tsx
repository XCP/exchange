'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { QUIET_BUTTON } from '@/components/browse/page-shell'
import { trackOnce } from '@/lib/analytics'
import { PASS, type Access } from '@/lib/hooks/useFullHistory'
import { pageList } from '@/lib/page-list'
import { useConnectFlow } from '@/lib/wallet/useConnectFlow'

export const PER_PAGE = [25, 50, 100] as const

/** A page of a list and how long a page is, with the way to change them. */
export type Place = readonly [{ page: number; per: number }, (to: { page: number; per: number }) => void]

/** That place kept with the page, so that coming back to a list comes back to it. */
export function placeIn(view: Record<string, string>, set: (changes: Record<string, string | null>) => void): Place {
  const page = Number(view.page)
  const per = PER_PAGE.find((c) => String(c) === view.per) ?? PER_PAGE[0]
  return [{ page: Number.isInteger(page) && page > 0 ? page : 1, per }, (to) => set({ page: to.page === 1 ? null : String(to.page), per: to.per === PER_PAGE[0] ? null : String(to.per) })]
}

const n = (v: number) => v.toLocaleString('en-US')
const STEP = 'flex h-10 items-center justify-center rounded-full px-3 font-medium transition-colors enabled:hover:bg-zinc-800 enabled:hover:text-zinc-50 disabled:text-zinc-700'

interface PagerProps { page: number; per: number; total: number; what: string; onPage: (page: number) => void; onPer: (per: number) => void }

/** Straight to any page of a long history, and how much of it to a page. */
export function Pager({ page, per, total, what, onPage, onPer }: PagerProps) {
  const pages = Math.max(1, Math.ceil(total / per))
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-2 tabular-nums">
      {pages > 1 && (
        <nav aria-label={`Pages of ${what}`} className="-ml-2 flex items-center gap-1 text-zinc-400 max-lg:-mr-2 max-lg:w-full max-sm:justify-between">
          <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page" className={STEP}><Arrow left /></button>
          {pageList(page, pages).map((p, i) => p == null
            ? <span key={`gap${i}`} aria-hidden className="hidden w-6 text-center text-zinc-600 sm:block">…</span>
            : <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)} className={`${STEP} min-w-10 ${p === page ? 'bg-zinc-800 text-zinc-50' : 'hidden sm:flex'}`}>{n(p)}</button>)}
          <span className="sm:hidden">of {n(pages)}</span>
          <button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} aria-label="Next page" className={STEP}><Arrow /></button>
          <button type="button" disabled={page === pages} onClick={() => onPage(pages)} className={STEP}>Last</button>
        </nav>
      )}
      <div className="flex min-h-10 flex-1 items-center justify-between gap-4 text-sm text-zinc-400 lg:justify-end">
        <span>{n((page - 1) * per + 1)}–{n(Math.min(total, page * per))} of {n(total)}<span className="sr-only"> {what}</span></span>
        {total > PER_PAGE[0] && (
          <select aria-label="Rows to a page" value={per} onChange={(e) => onPer(Number(e.target.value))} className="h-10 rounded-full bg-zinc-800 pl-3 pr-2 font-medium text-zinc-100">
            {PER_PAGE.map((c) => <option key={c} value={c}>{c} rows</option>)}
          </select>
        )}
      </div>
    </div>
  )
}

function Arrow({ left }: { left?: boolean }) {
  return <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={left ? 'M10 3L5 8l5 5' : 'M6 3l5 5-5 5'} /></svg>
}

const PassDialog = dynamic(() => import('@/components/home/pass-dialog').then((m) => m.PassDialog), { ssr: false })

/** Where the free part of a history ends: how much more there is, and what opens it. */
export function HistoryGate({ access, total, what, onRetry }: { access: Access; total: number | null; what: string; onRetry: () => void }) {
  const wallet = useConnectFlow()
  const [buying, setBuying] = useState(false)
  useEffect(() => trackOnce('pass offered'), [])
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-2xl bg-zinc-800/50 p-4 pl-5">
      <div>
        <h4 className="font-semibold text-zinc-50">{total ? `All ${n(total)} ${what}` : 'The whole history'}</h4>
        <p className="mt-0.5 text-zinc-400">
          {access === 'none' ? `No ${PASS} in this wallet` : access === 'unknown' ? 'Wallet balance didn’t load' : `Hold 1 ${PASS}`}
        </p>
        {wallet.connectError && access === 'guest' && <p className="mt-1 text-amber-300">{wallet.connectError}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {access === 'guest' && <button type="button" onClick={wallet.start} disabled={wallet.connecting} className={QUIET_BUTTON}>{wallet.connecting ? 'Connecting…' : 'I have one'}</button>}
        {access === 'unknown' ? <button type="button" onClick={onRetry} className={QUIET_BUTTON}>Try again</button>
          : <button type="button" disabled={access === 'checking'} onClick={() => setBuying(true)} className="flex h-11 items-center justify-center rounded-full bg-zinc-100 px-5 font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60">{access === 'checking' ? 'Checking…' : `Get ${PASS}`}</button>}
      </div>
      {wallet.walletModal}
      {buying && <PassDialog onClose={() => setBuying(false)} />}
    </div>
  )
}
