'use client'

import { useState, type ReactNode } from 'react'

/** The one button at the foot of a list. */
export const MORE_BUTTON = 'flex h-11 items-center justify-center gap-2 rounded-full bg-zinc-800 px-5 font-semibold text-zinc-100 transition-colors hover:bg-zinc-700 disabled:text-zinc-400'

/** What stands under a list: more of it, or the way to all of it. */
export function ListFoot({ children }: { children: ReactNode }) {
  return <div className="mt-3 flex gap-2">{children}</div>
}

/** More of a list. A short one that opens all at once passes `open`, and can be closed again. */
export function ShowMore({ onClick, open, loading = false }: { onClick: () => void; open?: boolean; loading?: boolean }) {
  return <button type="button" aria-expanded={open} disabled={loading} onClick={onClick} className={`${MORE_BUTTON} flex-1`}>{loading ? 'Loading…' : open ? 'Show less' : 'Show more'}</button>
}

/** A list already here in full, shown a stretch at a time. */
export function useStretch<T>(rows: T[], step: number): [T[], ReactNode] {
  const [count, setCount] = useState(step)
  return [rows.slice(0, count), rows.length > count ? <ListFoot><ShowMore onClick={() => setCount(count + step)} /></ListFoot> : null]
}

/** A list with nothing in it: that, in a few words, and the thing to do about it where there is one. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-center gap-4 px-2 py-14 text-center text-zinc-400"><p>{children}</p>{action}</div>
}

/** Stands in for rows on their way, as tall as they will be, so nothing below them jumps. */
export function Waiting({ rows, short = false, head = true }: { rows: number; short?: boolean; head?: boolean }) {
  return (
    <div role="status" aria-label="Loading">
      {head && <div className="hidden h-10 lg:block" />}
      <ul aria-hidden>
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className={`flex h-15 items-center gap-3 px-2 lg:gap-4 ${short ? 'lg:h-12' : ''}`}>
            {!short && <span className="size-9 rounded-lg bg-zinc-800/70" />}
            <span className="h-4 w-32 rounded bg-zinc-800/70" />
            <span className="ml-auto h-4 w-20 rounded bg-zinc-800/70" />
          </li>
        ))}
      </ul>
    </div>
  )
}
