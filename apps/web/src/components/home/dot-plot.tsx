'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { useNow } from '@/lib/hooks/useNow'
import { trend } from '@/lib/trend'

/** Where the highest and lowest stand, in percent from the top. */
const TOP = 5
const FLOOR = 95
/** Room at the sides for a whole dot, in percent. */
const SIDE = 1
/** Dates written under the chart; a phone has room for the outer two. */
const TICKS = [0, 1 / 3, 2 / 3, 1]

export interface Dot { key: string; time: number; value: number }

export const plotDate = (t: number, options: Intl.DateTimeFormatOptions = {}) => new Date(t * 1000).toLocaleDateString('en-US', { ...options, month: 'short', year: 'numeric', timeZone: 'UTC' })

/**
 * Things that happened now and then, up to today: a dot for each, and a line
 * along the usual level where there are enough of them to have one. The scale is logarithmic,
 * since values here span thousands. Nothing is drawn without dots.
 */
export function DotPlot({ dots, low, high, label, format, read }: { dots: Dot[]; low: number; high: number; label: string; format: (value: number) => string; /** The line above, about the dot pointed at, or the last. */ read: (index: number) => ReactNode }) {
  const now = useNow()
  const [pointed, setPointed] = useState<number | null>(null)
  const drawn = dots.length > 0
  const inside = (v: number) => Math.min(high, Math.max(low, v))
  // It always runs to today: stopping at the last one would make years ago look like yesterday.
  const [from, to] = drawn ? [dots[0].time, Math.max(now, dots.at(-1)!.time)] : [0, 0]
  const x = (t: number) => SIDE + (to === from ? 0.5 : (t - from) / (to - from)) * (100 - SIDE * 2)
  const y = (v: number) => FLOOR - (high === low ? 0.5 : Math.log(inside(v) / low) / Math.log(high / low)) * (FLOOR - TOP)
  const at = Math.min(pointed ?? dots.length - 1, dots.length - 1)
  const middle = Math.sqrt(low * high)
  const usual = useMemo(() => trend(dots), [dots])

  function point(e: React.PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const far = (i: number) => Math.hypot((x(dots[i].time) / 100) * box.width - (e.clientX - box.left), (y(dots[i].value) / 100) * box.height - (e.clientY - box.top))
    setPointed(dots.reduce((best, _, i) => (far(i) < far(best) ? i : best), 0))
  }

  return (
    <div aria-busy={!drawn}>
      <p className="flex h-8 items-baseline gap-3 overflow-hidden whitespace-nowrap px-2 text-sm text-zinc-400">{drawn ? read(at) : 'Loading…'}</p>
      <div className="mt-2 flex gap-3 px-2">
        <svg
          className="block h-40 min-w-0 flex-1 cursor-crosshair touch-pan-y overflow-visible text-green-400 sm:h-52" role="img" aria-label={drawn ? label : 'Loading'}
          onPointerMove={drawn ? point : undefined} onPointerDown={drawn ? point : undefined} onPointerLeave={() => setPointed(null)}
        >
          {[TOP, (TOP + FLOOR) / 2, FLOOR].map((h) => <line key={h} x1="0" x2="100%" y1={`${h}%`} y2={`${h}%`} className="stroke-zinc-800" />)}
          {dots.map((d) => <circle key={d.key} cx={`${x(d.time)}%`} cy={`${y(d.value)}%`} r="3.5" className={usual.length ? 'fill-zinc-400' : 'fill-current'} fillOpacity={(d.value === inside(d.value) ? 0.5 : 0.15) * (usual.length ? 0.7 : 1)} />)}
          {usual.length > 0 && (
            <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" className="overflow-visible">
              <polyline points={usual.map((p) => `${x(p.time)},${y(p.value)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
          {drawn && <circle cx={`${x(dots[at].time)}%`} cy={`${y(dots[at].value)}%`} r="6" fill="currentColor" stroke="#18181b" strokeWidth="2" />}
        </svg>
        <div aria-hidden className="relative w-16 shrink-0 text-right text-sm text-zinc-500">
          {drawn && (low === high ? [[(TOP + FLOOR) / 2, low]] : [[TOP, high], [(TOP + FLOOR) / 2, middle], [FLOOR, low]]).map(([h, value]) => <span key={h} className="absolute right-0 -translate-y-1/2" style={{ top: `${h}%` }}>{format(value)}</span>)}
        </div>
      </div>
      <div aria-hidden className="mt-2 flex h-5 justify-between pl-2 pr-21 text-sm text-zinc-500">
        {drawn && TICKS.map((t, i) => <span key={t} className={i % 3 ? 'hidden sm:block' : ''}>{t === 1 ? 'Today' : plotDate(from + t * (to - from))}</span>)}
      </div>
    </div>
  )
}
