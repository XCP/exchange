'use client'

import { createContext, useContext, type ReactNode } from 'react'

/**
 * Every message a trading form shows, in one shape.
 *
 * This existed seven times as copy-pasted markup across swap, limit and the
 * two dispense forms, and the copies had already drifted: blocking problems
 * were rendered as amber boxes while advisory ones got the identical box, and
 * the genuinely fatal messages ("not enough balance") were bare unboxed text.
 * A warning therefore carried more visual weight than an error.
 *
 * The tone is decided by ONE question — can you still submit?
 *
 *  - `error`   you cannot submit until this changes. Red, boxed.
 *  - `warn`    you can submit, but the outcome is not what you'd assume.
 *  - `success` it is done.
 *  - `info`    nothing is wrong; there is simply nothing to do here.
 *
 * That rule is deliberately mechanical. "How bad is this?" invites a
 * judgement call per message and is what let the copies drift; "does the
 * button work?" has exactly one answer per condition and can be checked
 * against the `ready` expression sitting a few lines away.
 */
export type NoticeTone = 'error' | 'warn' | 'success' | 'info'

const TONES: Record<NoticeTone, string> = {
  error: 'bg-red-500/10 text-red-300',
  warn: 'bg-amber-400/15 text-amber-200',
  success: 'bg-green-500/10 text-green-300',
  info: 'bg-zinc-800/50 text-zinc-300',
}

export function FormNotice({
  tone = 'warn',
  children,
  action,
}: {
  tone?: NoticeTone
  /** A few words. What to do about it belongs on the button. */
  children: ReactNode
  /** The one thing that would put it right. */
  action?: { label: string; onClick: () => void } | false | null
}) {
  return (
    <div className={`flex min-h-11 items-center justify-between gap-3 rounded-2xl py-1.5 pl-4 pr-1.5 text-sm ${TONES[tone]}`}>
      <p className="min-w-0 text-pretty">{children}</p>
      {action && (
        <button type="button" onClick={action.onClick} className="h-8 shrink-0 whitespace-nowrap rounded-full bg-white/10 px-3 font-medium text-zinc-50 transition-colors hover:bg-white/20">
          {action.label}
        </button>
      )}
    </div>
  )
}

/**
 * What every form says when it worked.
 *
 * One component because the wording is a promise about what happened —
 * broadcast, not confirmed — and four hand-maintained copies of that
 * sentence is four chances to overstate it on one page and not the others.
 */
export function TxBroadcast({ txid, onReset }: { txid: string; onReset: () => void }) {
  const next = useContext(AfterTrade)
  return (
    <>
      <div role="status" className="flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-green-500/10 py-1.5 pl-4 pr-1.5 text-sm text-green-300">
        <p>Broadcast</p>
        <a href={`https://www.xcp.io/tx/${txid}`} target="_blank" rel="noopener noreferrer" className="flex h-8 shrink-0 items-center rounded-full bg-white/10 px-3 font-medium text-zinc-50 transition-colors hover:bg-white/20">
          View
        </a>
      </div>
      {/* In the Buy button's place, so a second press can't pay twice. */}
      <button type="button" onClick={next ? next.onClick : onReset} className="w-full rounded-2xl bg-zinc-100 py-4 text-[17px] font-semibold text-zinc-950 transition-colors hover:bg-white">
        {next ? next.label : 'New trade'}
      </button>
    </>
  )
}

/** Where a sent trade leads, when it was made for something other than the next trade. */
export const AfterTrade = createContext<{ label: string; onClick: () => void } | null>(null)
