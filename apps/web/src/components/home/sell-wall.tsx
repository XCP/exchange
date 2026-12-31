'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { AssetArt, Digits, LiveDot, PANEL } from '@/components/home/live-table'
import { plainClick, useHomeTrade, type Pick } from '@/components/home/trade-state'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useMempoolDispenses } from '@/lib/hooks/useMempool'
import { useBtcPrice } from '@/lib/hooks/useNetworkInfo'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { tradeHref } from '@/lib/trade-link'
import { REACH, sellWall, type WallLevel } from '@/lib/sell-wall'

const ASSETS = ['XCP', 'PEPECASH']
/** Prices listed at first, and at most, which ends level with a full table beside it. */
const LEVELS = 11
const MORE_LEVELS = 23

/**
 * What XCP and PEPECASH cost in bitcoin right now, and how much stands in the
 * way of the price moving: the cheapest seller, the shape of everyone up to
 * twice that, then the exact prices, each leading to the buy form. Pointing at the chart or a row
 * asks the same question, what it takes to get this far.
 */
export function SellWall({ assets = ASSETS }: { assets?: string[] }) {
  const [asset, setAsset] = useState(assets[0])
  /** The price being pointed at, on the chart or a row. */
  const [pointed, setPointed] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const trade = useHomeTrade()
  const { dispensers, isLoading } = useAssetDispensers(asset, 200)
  const buying = useMempoolDispenses()
  const btcUsd = useBtcPrice()
  const { price, quantity, money } = useDisplayPreferences()
  const levels = useMemo(() => sellWall(dispensers), [dispensers])
  const best = levels[0]
  const level = pointed == null ? levels.at(-1) : levels.findLast((l) => l.price <= pointed) ?? best
  const toPick = (l: WallLevel): Pick => ({
    key: `${asset}:${l.price}`,
    plan: { kind: 'dispenser', asset, label: asset, address: l.seller },
    summary: `${quantity(l.amount)} for sale at this price`,
    price: { ...price(l.price, 'BTC'), money: money(btcUsd == null ? null : l.price * btcUsd, true), usd: btcUsd == null ? null : l.price * btcUsd },
  })
  const usd = (btc: number) => money(btcUsd == null ? null : btc * btcUsd)

  return (
    <section aria-label={`${asset} for sale`} className={`self-start ${PANEL}`}>
      {assets.length === 1 ? <h2 className="px-2 text-xl font-semibold text-zinc-100">For sale with BTC</h2> : <div className="flex rounded-full bg-zinc-950/60 p-1">
        {assets.map((a) => (
          <button
            key={a}
            type="button"
            aria-pressed={asset === a}
            onClick={() => { setAsset(a); setPointed(null) }}
            className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-full font-semibold transition-colors ${asset === a ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-100'}`}
          >
            <AssetArt asset={a} className="size-5 rounded-full" size={20} />
            {a}
          </button>
        ))}
      </div>}
      {!best || !level ? (
        <p className="px-2 py-10 text-zinc-400">{isLoading ? 'Loading sellers…' : `Nobody is selling ${asset} for BTC right now.`}</p>
      ) : (
        <div className="tabular-nums" onMouseLeave={() => setPointed(null)}>
          <p className="mt-5 flex items-baseline justify-between gap-3 whitespace-nowrap px-2">
            <span className="text-2xl font-semibold tracking-[-0.02em] text-zinc-50">
              <Digits>{price(best.price, 'BTC').number}</Digits> <span className="text-base font-medium tracking-normal text-zinc-500">{price(best.price, 'BTC').unit}</span>
            </span>
            <span className="text-zinc-400">{money(btcUsd == null ? null : best.price * btcUsd, true)}</span>
          </p>
          <p className="mt-2 px-2 text-zinc-400">
            <b className="font-semibold text-zinc-100">{usd(level.clears)}</b> buys {quantity(level.upTo)} {asset}
          </p>
          <Depth levels={levels} pointed={pointed} average={level.clears / level.upTo} onPoint={setPointed} />
          <div aria-hidden className="mt-4 flex h-8 items-center px-2 text-sm text-zinc-500">
            <span className="flex-1">{price(best.price, 'BTC').unit}</span>
            <span className="w-20 text-right">For sale</span>
            <span className="w-20 text-right">To clear</span>
          </div>
          <ol>
            {levels.slice(0, open ? MORE_LEVELS : LEVELS).map((l) => {
              const p = price(l.price, 'BTC')
              return (
                <li key={l.price}>
                  <Link
                    href={trade ? `/${encodeURIComponent(asset)}` : tradeHref(asset, { side: 'buy', way: 'btc', seller: l.seller })}
                    onClick={(e) => {
                      if (!trade || !plainClick(e)) return
                      e.preventDefault()
                      trade.choose(toPick(l), levels.slice(0, open ? MORE_LEVELS : LEVELS).map(toPick))
                    }}
                    onMouseEnter={() => setPointed(l.price)}
                    onFocus={() => setPointed(l.price)}
                    className={`flex h-10 items-center rounded-xl px-2 transition-colors ${pointed != null && level === l ? 'bg-zinc-800/60' : ''}`}
                  >
                    <span className="flex flex-1 items-center gap-2 text-zinc-100">
                      <span><Digits>{p.number}</Digits></span>
                      {l.txHashes.some((t) => buying.has(t)) && <><LiveDot /><span className="sr-only">being bought now</span></>}
                    </span>
                    <span className="w-20 text-right text-zinc-300">{quantity(l.amount)}</span>
                    <span className="w-20 text-right text-zinc-100">{usd(l.clears)}</span>
                  </Link>
                </li>
              )
            })}
          </ol>
          {levels.length > LEVELS && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="mt-5.5 flex h-12 w-full items-center justify-center rounded-full bg-zinc-800 font-semibold text-zinc-100 transition-colors hover:bg-zinc-700"
            >
              {open ? 'Show less' : 'Show more'}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

const W = 300
const H = 96

/**
 * Everything for sale at each price or less, climbing a step per seller.
 * Pointing draws a line there and shades what is below it, the same amount the
 * sentence above the chart puts a price on. The line carries the price it
 * stands at, and the average paid for everything up to it.
 */
function Depth({ levels, pointed, average, onPoint }: { levels: WallLevel[]; pointed: number | null; average: number; onPoint: (price: number | null) => void }) {
  const { price } = useDisplayPreferences()
  const from = levels[0].price
  const x = (p: number) => ((p / from - 1) / (REACH - 1)) * W
  const top = levels.at(-1)!.upTo
  const y = (amount: number) => H - (amount / top) * (H - 6)
  /** The steps up to a price, ending there. */
  const steps = (until: number) =>
    `M0,${H}` + levels.filter((l) => l.price <= until).map((l) => `H${x(l.price)}V${y(l.upTo)}`).join('') + `H${x(until)}`
  const end = from * REACH
  const all = steps(end)
  const across = pointed == null ? 0 : x(pointed) / W
  const at = price(pointed, 'BTC')

  function point(e: React.PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const share = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
    onPoint(from * (1 + share * (REACH - 1)))
  }

  return (
    <div className="mt-1 px-2">
      {/* Slides with the line, and leans inward so it never leaves the chart. */}
      <div aria-hidden className="relative h-6 text-sm">
        {pointed != null && (
          <span className="absolute whitespace-nowrap text-zinc-400" style={{ left: `${across * 100}%`, transform: `translateX(-${across * 100}%)` }}>
            <span className="font-medium text-zinc-100">{at.number} {at.unit}</span> avg {price(average, 'BTC').number}
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block h-28 w-full cursor-crosshair touch-pan-y text-red-400"
        role="img"
        aria-label="Amount for sale at each price, up to double the cheapest"
        onPointerMove={point}
        onPointerDown={point}
      >
        <path d={`${all}V${H}Z`} fill="currentColor" fillOpacity={pointed == null ? 0.3 : 0.1} />
        {pointed != null && <path d={`${steps(pointed)}V${H}Z`} fill="currentColor" fillOpacity="0.35" />}
        <path d={all} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="2" strokeLinejoin="round" />
        {pointed != null && <line x1={x(pointed)} x2={x(pointed)} y1="0" y2={H} stroke="white" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div aria-hidden className="mt-1.5 flex justify-between text-sm text-zinc-500">
        <span>{price(from, 'BTC').number}</span>
        <span>{price(end, 'BTC').number} {price(end, 'BTC').unit}</span>
      </div>
    </div>
  )
}
