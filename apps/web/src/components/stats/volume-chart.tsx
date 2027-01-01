'use client'

import { useState } from 'react'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useNow } from '@/lib/hooks/useNow'
import { volumeBars, type DayVolume, type Span } from '@/lib/volume-bars'

const date = (t: number, options: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })
const named = (t: number, span: Span) => span === 'all' ? `Q${Math.floor(new Date(t * 1000).getUTCMonth() / 3) + 1} ${new Date(t * 1000).getUTCFullYear()}` : `${span === '1y' ? 'Week of ' : ''}${date(t, { month: 'short', day: 'numeric' })}`

/** What traded, period by period. Point at one to read it. */
export function VolumeChart({ days, span, unit, noun, loading }: { days: DayVolume[]; span: Span; unit: string; noun: string; loading: boolean }) {
  const now = useNow()
  const { quantity } = useDisplayPreferences()
  const [pointed, setPointed] = useState<number | null>(null)
  const bars = volumeBars(days, span, now)
  const top = Math.max(...bars.map((b) => b.volume), 0)
  // Until one is pointed at, the latest with anything in it: a period just begun has nothing to say.
  const at = bars[pointed ?? -1] ?? bars.findLast((b) => b.count > 0) ?? bars.at(-1)
  const ticks = bars.length ? [0, 1 / 3, 2 / 3, 1].map((t) => bars[Math.round(t * (bars.length - 1))].start) : []
  return (
    <div className={`tabular-nums transition-opacity ${loading && bars.length ? 'opacity-50' : ''}`} aria-busy={loading}>
      <p className="flex h-8 items-baseline gap-3 overflow-hidden whitespace-nowrap px-2 text-sm text-zinc-400">
        {at ? <><span className="text-xl font-semibold text-zinc-50">{quantity(at.volume)} {unit}</span><span>{at.count.toLocaleString('en-US')} {noun}</span><span className="ml-auto">{named(at.start, span)}{at.open && ', so far'}</span></> : loading ? 'Loading…' : 'Nothing traded'}
      </p>
      <div className="mt-2 flex gap-3 px-2">
        <div
          role="img" aria-label={`${unit} traded by ${span === 'all' ? 'quarter' : span === '1y' ? 'week' : 'day'}`}
          className="flex h-44 min-w-0 flex-1 touch-pan-y items-end border-y border-zinc-800 sm:h-56"
          onPointerLeave={() => setPointed(null)}
        >
          {bars.map((b, i) => (
            <span key={b.start} onPointerEnter={() => setPointed(i)} onPointerDown={() => setPointed(i)} className="group flex h-full min-w-0 flex-1 cursor-crosshair items-end px-px">
              <span className={`w-full rounded-t-[3px] ${pointed === i ? 'bg-green-300' : b.open ? 'bg-green-400/40' : 'bg-green-400/80'}`} style={{ height: b.volume > 0 ? `max(2px, ${(b.volume / top) * 100}%)` : 0 }} />
            </span>
          ))}
        </div>
        <div aria-hidden className="flex w-12 shrink-0 flex-col justify-between text-right text-sm text-zinc-500">
          {top > 0 && <><span className="-mt-2">{quantity(top)}</span><span>{quantity(top / 2)}</span><span className="-mb-2">0</span></>}
        </div>
      </div>
      <div aria-hidden className="mt-2 flex h-5 justify-between pl-2 pr-17 text-sm text-zinc-500">
        {ticks.map((t, i) => <span key={t} className={i % 3 ? 'hidden sm:block' : ''}>{span === 'all' ? new Date(t * 1000).getUTCFullYear() : date(t, { month: 'short', day: 'numeric' })}</span>)}
      </div>
    </div>
  )
}
