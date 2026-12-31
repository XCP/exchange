'use client'

import Link from 'next/link'
import { PASS, type Access } from '@/lib/hooks/useFullHistory'
import { pageList } from '@/lib/page-list'
import { useConnectFlow } from '@/lib/wallet/useConnectFlow'

export const PER_PAGE = [25, 50, 100] as const

const n = (v: number) => v.toLocaleString('en-US')
const STEP = 'flex h-10 items-center justify-center rounded-full px-3 font-medium transition-colors enabled:hover:bg-zinc-800 enabled:hover:text-zinc-50 disabled:text-zinc-700'

interface PagerProps { page: number; per: number; total: number; what: string; onPage: (page: number) => void; onPer: (per: number) => void }

/** Straight to any page of a long history, and how much of it to a page. */
export function Pager({ page, per, total, what, onPage, onPer }: PagerProps) {
  const pages = Math.max(1, Math.ceil(total / per))
  return (
    <div className="mt-3 space-y-2 border-t border-zinc-800 px-2 pt-3 tabular-nums">
      {pages > 1 && (
        <nav aria-label={`Pages of ${what}`} className="-mx-2 flex items-center justify-between gap-1 text-zinc-400 sm:justify-start">
          <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page" className={STEP}><Arrow left /></button>
          {pageList(page, pages).map((p, i) => p == null
            ? <span key={`gap${i}`} aria-hidden className="hidden w-6 text-center text-zinc-600 sm:block">…</span>
            : <button key={p} type="button" aria-label={`Page ${p}`} aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)} className={`${STEP} min-w-10 ${p === page ? 'bg-zinc-800 text-zinc-50' : 'hidden sm:flex'}`}>{n(p)}</button>)}
          <span className="sm:hidden">of {n(pages)}</span>
          <button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} aria-label="Next page" className={STEP}><Arrow /></button>
          <button type="button" disabled={page === pages} onClick={() => onPage(pages)} className={`${STEP} sm:ml-auto`}>Last</button>
        </nav>
      )}
      <div className="flex items-center justify-between gap-4 text-sm text-zinc-500">
        <span>{n((page - 1) * per + 1)} to {n(Math.min(total, page * per))} of {n(total)} {what}</span>
        {total > PER_PAGE[0] && (
          <span role="group" aria-label="Rows to a page" className="flex items-center">
            <span className="mr-1 hidden sm:inline">Show</span>
            {PER_PAGE.map((c) => <button key={c} type="button" aria-pressed={per === c} onClick={() => onPer(c)} className={`h-10 rounded-full px-3 font-medium transition-colors ${per === c ? 'text-zinc-50' : 'text-zinc-500 hover:text-zinc-200'}`}>{c}</button>)}
          </span>
        )}
      </div>
    </div>
  )
}

function Arrow({ left }: { left?: boolean }) {
  return <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={left ? 'M10 3L5 8l5 5' : 'M6 3l5 5-5 5'} /></svg>
}

const BUTTON = 'flex h-11 shrink-0 items-center justify-center rounded-full bg-zinc-100 px-5 font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60'

/** Where the free part of a history ends: how much more there is, and what opens it. */
export function HistoryGate({ access, total, what, onRetry }: { access: Access; total: number | null; what: string; onRetry: () => void }) {
  const wallet = useConnectFlow()
  return (
    <div className="mt-3 flex flex-col gap-4 rounded-2xl bg-zinc-800/50 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
      <div>
        <h4 className="font-semibold text-zinc-50">{total ? `See all ${n(total)} ${what}` : 'See the whole history'}</h4>
        <p className="mt-0.5 text-zinc-400">
          {access === 'none' ? `The connected wallet holds no ${PASS}. Any amount opens every page.`
            : access === 'unknown' ? `Could not check this wallet for ${PASS} just now.`
              : `Hold any amount of ${PASS} to go straight to any page, back to the first.`}
        </p>
        {wallet.connectError && access === 'guest' && <p className="mt-1 text-amber-300">{wallet.connectError}</p>}
      </div>
      {access === 'none' ? <Link href={`/${PASS}`} className={BUTTON}>Get {PASS}</Link>
        : access === 'unknown' ? <button type="button" onClick={onRetry} className={BUTTON}>Try again</button>
          : access === 'checking' ? <span className="text-zinc-400">Checking your wallet…</span>
            : <button type="button" onClick={wallet.start} disabled={wallet.connecting} className={BUTTON}>{wallet.connecting ? 'Connecting…' : 'Connect wallet'}</button>}
      {wallet.walletModal}
    </div>
  )
}
