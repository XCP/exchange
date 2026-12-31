'use client'

import { useMemo, useState } from 'react'
import { Digits, PANEL } from '@/components/home/live-table'
import { useUsdPer } from '@/components/home/use-pick'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { depthAt, type DepthPoint } from '@/lib/market-depth'
import { openOrders } from '@/lib/open-offers'

const W = 300
const H = 96
/** As far as the chart goes either way, and how finely it is drawn. */
const REACH = 0.5
const STEPS = 100
/** The moves in price the table puts a figure on. */
const MOVES = [0.05, 0.1, 0.25, 0.5]

/**
 * How much it takes to move the price, orders and pool together. The list of
 * orders shows only the pool's nearest prices; this is the rest of it.
 */
export function DepthCard({ asset, label }: { asset: string; label: string }) {
  const venue = useAssetPoolVenue(asset === 'XCP' ? null : asset).preferred
  const { orders } = useLatestOrders('open', { baseAsset: asset, includeTotal: false })
  const height = useLatestBlock()?.height ?? null
  const usdPer = useUsdPer()
  const { price, quantity, money } = useDisplayPreferences()
  const [pointed, setPointed] = useState<number | null>(null)
  const rows = useMemo(() => openOrders(orders, height), [orders, height])
  if (venue?.counter_asset !== 'XCP' || !(venue.asset_reserve > 0) || !(venue.counter_reserve > 0)) return null

  const at = (move: number) => depthAt(asset, venue, rows, move)
  const side = (sign: 1 | -1) => Array.from({ length: STEPS + 1 }, (_, i) => at((sign * Math.max(i, 0.001) * REACH) / STEPS))
  const [selling, buying] = [side(-1), side(1)]
  const top = Math.max(selling.at(-1)!.xcp, buying.at(-1)!.xcp)
  const x = (move: number) => W / 2 + (move / REACH) * (W / 2)
  const y = (p: DepthPoint) => H - (p.xcp / top) * (H - 6)
  const line = (points: DepthPoint[]) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.move).toFixed(1)},${y(p).toFixed(1)}`).join('')
  const worth = (xcp: number) => (usdPer.XCP == null ? `${quantity(xcp)} XCP` : money(xcp * usdPer.XCP))
  const spot = venue.counter_reserve / venue.asset_reserve
  const here = pointed == null ? null : at(pointed)
  const shown = price(here?.price ?? spot, 'XCP')

  function point(e: React.PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const share = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
    setPointed((share * 2 - 1) * REACH || 0.0001)
  }

  return (
    <section aria-label={`${label} depth`} className={`tabular-nums xl:sticky xl:top-20 ${PANEL}`}>
      <div className="flex items-baseline justify-between px-2">
        <h2 className="text-xl font-semibold text-zinc-100">Depth</h2>
        <span className="text-sm text-zinc-500">Orders and pool</span>
      </div>
      <p className="mt-3 flex items-baseline justify-between gap-3 whitespace-nowrap px-2">
        <span className="text-zinc-100"><Digits>{shown.number}</Digits> <span className="text-zinc-500">XCP</span></span>
        <span className="text-sm text-zinc-400">{here ? `${here.move > 0 ? '+' : '−'}${Math.abs(here.move * 100).toFixed(0)}%` : 'Pool price now'}</span>
      </p>
      <p className="px-2 text-sm text-zinc-400">
        {here
          ? <>{here.move > 0 ? 'Buying' : 'Selling'} <span className="text-zinc-100">{quantity(here.amount)}</span> for <span className="text-zinc-100">{worth(here.xcp)}</span> gets it there</>
          : 'What it takes to move the price'}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-2 block h-28 w-full cursor-crosshair touch-pan-y px-2" role="img"
        aria-label="How much can be sold and bought before the price moves up to half either way"
        onPointerMove={point} onPointerDown={point} onPointerLeave={() => setPointed(null)}
      >
        {[{ points: selling, end: x(-REACH), color: 'text-green-400', on: pointed == null || pointed < 0 }, { points: buying, end: x(REACH), color: 'text-red-400', on: pointed == null || pointed > 0 }].map(({ points, end, color, on }) => (
          <g key={color} className={color} opacity={on ? 1 : 0.35}>
            <path d={`${line(points)}L${end},${H}L${W / 2},${H}Z`} fill="currentColor" fillOpacity="0.25" />
            <path d={line(points)} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </g>
        ))}
        {pointed != null && <line x1={x(pointed)} x2={x(pointed)} y1="0" y2={H} stroke="white" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div aria-hidden className="mt-1 flex justify-between px-2 text-sm text-zinc-500"><span>−50%</span><span>Now</span><span>+50%</span></div>
      <table className="mt-3 w-full">
        <thead>
          <tr className="h-8 text-sm text-zinc-500">
            <th scope="col" className="px-2 text-left font-normal">Price moves</th>
            <th scope="col" className="text-right font-normal">Down, sell</th>
            <th scope="col" className="px-2 text-right font-normal">Up, buy</th>
          </tr>
        </thead>
        <tbody>
          {MOVES.map((m) => (
            <tr key={m} className="h-10">
              <th scope="row" className="px-2 text-left font-normal text-zinc-100">{m * 100}%</th>
              <td className="text-right text-zinc-100">{worth(at(-m).xcp)}</td>
              <td className="px-2 text-right text-zinc-100">{worth(at(m).xcp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
