'use client'

import { useState } from 'react'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useNow } from '@/lib/hooks/useNow'
import { volumeBars, type DayVolume, type Span } from '@/lib/volume-bars'

const date = (t: number, options: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })
const named = (t: number, span: Span) => span === 'all' ? `Q${Math.floor(new Date(t * 1000).getUTCMonth() / 3) + 1} ${new Date(t * 1000).getUTCFullYear()}` : `${span === '1y' ? 'week of ' : ''}${date(t, { month: 'short', day: 'numeric' })}`

/** What traded in all, and period by period: pointing at a bar puts it in the place of the total. */
export function VolumeChart({ days, span, unit, noun, total, about, loading }: { days: DayVolume[]; span: Span; unit: string; noun: string; /** All of it, or null while unknown. */ total: number | null; /** What else there is to say of all of it. */ about: string; loading: boolean }) {
  const now = useNow()
  const { quantity } = useDisplayPreferences()
  const [pointed, setPointed] = useState<number | null>(null)
  const bars = volumeBars(days, span, now)
  const top = Math.max(...bars.map((b) => b.volume), 0)
  const at = bars[pointed ?? -1]
  const ticks = bars.length ? [0, 1 / 3, 2 / 3, 1].map((t) => bars[Math.round(t * (bars.length - 1))].start) : []
  return (
    <div className={`tabular-nums transition-opacity ${loading && bars.length ? 'opacity-50' : ''}`} aria-busy={loading}>
      <div className="px-2">
        <p className="text-4xl font-semibold tracking-[-0.03em] text-zinc-50">{at ? quantity(at.volume) : total == null ? '–' : quantity(total)} <span className="text-zinc-500">{unit}</span></p>
        <p className="mt-1 h-6 truncate text-sm leading-6 text-zinc-400 sm:text-base">{at ? `${at.count.toLocaleString('en-US')} ${noun}, ${named(at.start, span)}${at.open ? ' so far' : ''}` : about}</p>
      </div>
      <div className="mt-6 flex gap-3 px-2">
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
