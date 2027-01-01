'use client'

import { useState, type ReactNode } from 'react'
import { Change } from '@/components/home/live-table'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useNow } from '@/lib/hooks/useNow'
import { volumeBars, volumeBefore, type DayVolume, type Span } from '@/lib/volume-bars'

const date = (t: number, options: Intl.DateTimeFormatOptions) => new Date(t * 1000).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })
const named = (t: number, span: Span) => span === 'all' ? `Q${Math.floor(new Date(t * 1000).getUTCMonth() / 3) + 1} ${new Date(t * 1000).getUTCFullYear()}` : `${span === '1y' ? 'Week of ' : ''}${date(t, { month: 'short', day: 'numeric' })}`
const SPAN_NAMES = { '30d': 'Past 30 days', '1y': 'Past year', all: 'Since 2014' }

/** What everything traded came to in dollars, and through which door. Pointing at a bar puts it in the place of the total. */
export function VolumeChart({ days, span, loading, children }: { days: DayVolume[]; span: Span; loading: boolean; /** The choice of period, beside the total. */ children: ReactNode }) {
  const now = useNow()
  const { money } = useDisplayPreferences()
  const [pointed, setPointed] = useState<number | null>(null)
  const bars = volumeBars(days, span, now)
  const before = volumeBefore(days, span, now)
  const top = Math.max(...bars.map((b) => b.volume), 0)
  const bar = bars[pointed ?? -1]
  const all = bars.reduce((n, b) => ({ volume: n.volume + b.volume, dispensed: n.dispensed + b.dispensed, count: n.count + b.count }), { volume: 0, dispensed: 0, count: 0 })
  const at = bar ?? all
  const known = bars.length > 0
  const ticks = known ? [0, 1 / 3, 2 / 3, 1].map((t) => bars[Math.round(t * (bars.length - 1))].start) : []
  const door = (name: string, color: string, volume: number) => (
    <span className="flex items-center gap-2"><span aria-hidden className={`size-2.5 rounded-sm ${color}`} />{name} <span className="font-medium text-zinc-100">{known ? money(volume) : '–'}</span></span>
  )
  return (
    <div className={`tabular-nums transition-opacity ${loading && known ? 'opacity-50' : ''}`} aria-busy={loading}>
      <div className="flex items-start justify-between gap-3 pl-2">
        <p className="flex h-11 items-center text-zinc-400">{bar ? `${named(bar.start, span)}${bar.open ? ' so far' : ''}` : SPAN_NAMES[span]}</p>
        {children}
      </div>
      <div className="px-2">
        <p className="flex items-baseline gap-3 text-4xl font-semibold tracking-[-0.03em] text-zinc-50">{known ? money(at.volume) : '–'}{!bar && before && before.volume > 0 && <span title="Against the same length of time before" className="text-base font-medium tracking-normal"><Change value={(all.volume / before.volume - 1) * 100} /></span>}</p>
        <div className="mt-3 flex h-6 items-center gap-x-4 whitespace-nowrap text-sm text-zinc-400 sm:gap-x-6 sm:text-base">{door('DEX', 'bg-green-600', at.volume - at.dispensed)}{door('Dispensers', 'bg-blue-500', at.dispensed)}</div>
      </div>
      <div className="mt-6 flex gap-3 px-2">
        <div
          role="img" aria-label={`Traded by ${span === 'all' ? 'quarter' : span === '1y' ? 'week' : 'day'}, in dollars`}
          className="flex h-44 min-w-0 flex-1 touch-pan-y items-end border-y border-zinc-800 sm:h-56"
          onPointerLeave={() => setPointed(null)}
        >
          {bars.map((b, i) => (
            <span key={b.start} onPointerEnter={() => setPointed(i)} onPointerDown={() => setPointed(i)} className={`flex h-full min-w-0 flex-1 cursor-crosshair items-end px-px transition-opacity ${pointed == null || pointed === i ? '' : 'opacity-50'}`}>
              <span className={`flex w-full flex-col overflow-hidden rounded-t-[3px] ${b.volume > top / 20 ? 'gap-0.5' : ''}`} style={{ height: b.volume > 0 ? `max(2px, ${(b.volume / top) * 100}%)` : 0 }}>
                {b.dispensed > 0 && <span className="w-full bg-blue-500" style={{ flex: `${b.dispensed} 1 0` }} />}
                {b.volume - b.dispensed > 0 && <span className="w-full bg-green-600" style={{ flex: `${b.volume - b.dispensed} 1 0` }} />}
              </span>
            </span>
          ))}
        </div>
        <div aria-hidden className="flex w-14 shrink-0 flex-col justify-between text-right text-sm text-zinc-500">
          {top > 0 && <><span className="-mt-2">{money(top)}</span><span>{money(top / 2)}</span><span className="-mb-2">0</span></>}
        </div>
      </div>
      <div aria-hidden className="mt-2 flex h-5 justify-between pl-2 pr-19 text-sm text-zinc-500">
        {ticks.map((t, i) => <span key={t} className={i % 3 ? 'hidden sm:block' : ''}>{span === 'all' ? new Date(t * 1000).getUTCFullYear() : date(t, { month: 'short', day: 'numeric' })}</span>)}
      </div>
    </div>
  )
}
