'use client'

import type { ReactNode } from 'react'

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
}: {
  tone?: NoticeTone
  children: ReactNode
}) {
  return (
    <p className={`text-pretty rounded-2xl px-4 py-3 text-sm ${TONES[tone]}`}>{children}</p>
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
  return (
    <FormNotice tone="success">
      Broadcast —{' '}
      <a
        href={`https://xcp.io/tx/${txid}`}
        target="_blank"
        rel="noopener noreferrer"
        className="underline"
      >
        view transaction
      </a>
      <button onClick={onReset} className="ml-2 underline opacity-70 transition-opacity hover:opacity-100">
        Reset
      </button>
    </FormNotice>
  )
}
