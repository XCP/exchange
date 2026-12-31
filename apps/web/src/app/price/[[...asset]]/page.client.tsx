'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  type Time,
} from 'lightweight-charts'
import { Choices, MAIN_BUTTON } from '@/components/browse/page-shell'
import { AssetArt, Change, PANEL } from '@/components/home/live-table'
import { usePriceHistory, bitcoinSupply } from '@/lib/hooks/usePriceHistory'
import { useBlockHeight } from '@/lib/hooks/useNetworkInfo'
import { formatBig } from '@/utils/format-analytics'
import { priceHeading, priceTitle } from '@/lib/price-title'
import { replacePairPath } from '@/lib/trade-routes'
import { PRICE_EVENTS, type PriceEvent } from '@/lib/price-events'
import { PriceChart, MARKER_COLOR, type Coin } from '@/components/price-chart'

/**
 * Price and market cap for the two assets everything else is priced through.
 *
 * Only ever these two: every other asset on the exchange has its own page at
 * /ASSET, priced in its own market. XCP and BTC are the ones with no such
 * market to point at — they ARE the denominators — so their dollar history is
 * the thing worth showing, and it comes from the same daily calendar the
 * charts elsewhere use to convert into USD.
 */

/**
 * The ratio tab is XCP priced in BITCOIN, shown in satoshis.
 *
 * It is the one number a Counterparty holder actually lives in — every market
 * on the exchange settles against XCP or BTC, so how the two move against
 * each other is the exchange rate underneath everything else. In BTC it reads
 * 0.00002439, which no one can compare at a glance; in sats it reads 2,439.
 */
const SATS_PER_BTC = 1e8

/**
 * The milestone dot colour, shared by the chart markers and the sample dot on
 * the Annotations button. One constant so the button cannot advertise a colour
 * the chart no longer draws — the dot only hints at what the toggle does if it
 * is literally the same dot.
 */

/**
 * `deep` marks the windows that need more than the shallow payload. 1M and 1Y
 * fit inside the 400-day calendar every other chart on the site already
 * fetches, so the common case costs no extra request at all.
 */
const WINDOWS = [
  { label: '1M', days: 30, deep: false },
  { label: '1Y', days: 365, deep: false },
  { label: '5Y', days: 1825, deep: true },
  { label: 'All', days: Infinity, deep: true },
] as const

/** Bitcoin is not sold here, so its button leads to an outside swap service we have no tie to. */
const BUY_BTC = 'https://simpleswap.io'

export default function PriceClient({ initial }: { initial: Coin }) {
  const [coin, setCoin] = useState<Coin>(initial)
  const [window_, setWindow] = useState<(typeof WINDOWS)[number]['label']>('1Y')
  /**
   * Milestone dots, on from the start: behind a button nobody found them. The
   * list under the chart says what each one is.
   */
  const [annotations, setAnnotations] = useState(true)
  const height = useBlockHeight()

  const spec = WINDOWS.find((w) => w.label === window_) ?? WINDOWS[0]
  const { rows, stats, isLoading } = usePriceHistory(spec.deep)
  const series = useMemo(() => {
    const sliced = spec.days === Infinity ? rows : rows.slice(-spec.days)
    return sliced.map((r) => ({
      time: Math.floor(Date.parse(`${r.day}T00:00:00Z`) / 1000) as Time,
      value: valueOf(r, coin),
    }))
  }, [rows, spec.days, coin])

  const latest = rows.at(-1)
  const price = latest ? valueOf(latest, coin) : null

  // Supply comes from the calendar for XCP and from the emission schedule for
  // BTC — neither needs a request beyond what the page already makes.
  // Memoised only because it loops the halving epochs; the cost is trivial but
  // it has no reason to run on every render.
  const btcSupply = useMemo(() => (height ? bitcoinSupply(height) : null), [height])
  // From the server stats, which see the whole calendar — `latest` is only the
  // last row of the WINDOW, and a shallow window still has today in it, but
  // reading supply from the authoritative figure keeps the two in step.
  const xcpSupply = stats?.supply ?? latest?.supply ?? null
  const supply = coin === 'BTC' ? btcSupply : coin === 'XCP' ? xcpSupply : null
  const marketCap =
    coin === 'RATIO' || price == null || supply == null ? null : price * supply

  /**
   * How the two market caps compare, for the ratio tab.
   *
   * Current only, and deliberately not charted: a historical series would need
   * bitcoin's supply on every past day, which means a block height per day
   * that this calendar does not carry. Deriving today's from the current tip
   * is exact; back-filling it would be a guess drawn as a line.
   */
  const capRatio =
    latest && btcSupply && xcpSupply
      ? (latest.xcp * xcpSupply) / (latest.btc * btcSupply)
      : null
  /** How many XCP one bitcoin buys, which is the ratio the other way up. */
  const xcpPerBtc = latest && latest.xcp > 0 ? latest.btc / latest.xcp : null

  /**
   * Change across the window ON SCREEN, so the figure always answers the
   * chart beside it: first plotted close to last plotted close. Switching the
   * window changes the number because it changes the question.
   *
   * Both ends are shown rather than just the percentage — a bare "−58.2% 1Y"
   * cannot tell you whether it means the last 365 days, the calendar year, or
   * something else, and the two prices say it without ambiguity.
   */
  const first = series[0]?.value
  const change = first && price != null && first > 0 ? ((price - first) / first) * 100 : null

  /**
   * Highest daily close on record — from the server, which sees the whole
   * calendar. Deriving it here would mean downloading twelve years to draw
   * one, and computing it from a window would quietly turn "all-time high"
   * into "highest lately", which is a wrong number rather than a slow one.
   *
   * A daily close, not an intraday high: the calendar has one price per day,
   * so a wick that closed lower is not in the data.
   */
  const ath = coin === 'BTC' ? stats?.ath.btc : coin === 'XCP' ? stats?.ath.xcp : stats?.ath.ratio

  /**
   * What this tab annotates.
   *
   * The all-time high is DERIVED from the same server stat the figure below
   * the chart shows, not written into the hardcoded list — a pinned date would
   * quietly become wrong the day a new high is set, and a chart whose marker
   * disagrees with its own caption is worse than one with no marker.
   *
   * It is also the only annotation bitcoin gets. The Counterparty milestones
   * have nothing to do with BTC's price, but its own peak is a fact about the
   * line being drawn.
   */
  const chartEvents = useMemo<PriceEvent[]>(() => {
    const peak: PriceEvent[] = ath
      ? [{
          day: ath.day,
          label: `${coin === 'RATIO' ? 'XCP/BTC' : coin} all-time high`,
          note: `Highest daily close, ${show(ath.value, coin)}`,
          solo: true,
        }]
      : []
    return coin === 'BTC' ? peak : [...PRICE_EVENTS, ...peak]
  }, [ath, coin])

  // Switching coins stays on the page, so the browser tab has to be told; it follows the live price too.
  useEffect(() => {
    if (price != null) document.title = `${priceTitle(coin, price)} | XCP DEX`
  }, [coin, price])

  const toggleMilestones = () => {
    // Most are years old. Turning them on over a window that holds none would look broken.
    const from = rows[Math.max(0, rows.length - series.length)]?.day ?? ''
    if (!annotations && !chartEvents.some((e) => e.day >= from)) setWindow('All')
    setAnnotations(!annotations)
  }

  const select = (next: Coin) => {
    setCoin(next)
    /**
     * Ratio has no segment of its own — it is what /price means. The two
     * coins get a spelling because someone linking to "the XCP price" wants
     * to land on it, whereas the ratio is the page's own subject and a
     * /price/RATIO would be a second name for the same thing.
     *
     * Rewritten rather than navigated so the chosen window survives.
     */
    replacePairPath(next === 'RATIO' ? '/price' : `/price/${next}`)
  }

  const [supplyLabel, supplyText] = coin === 'RATIO'
    ? ['One BTC buys', xcpPerBtc != null ? `${formatBig(xcpPerBtc)} XCP` : '–']
    : ['Supply', supply != null ? `${formatBig(supply)} ${coin}` : '–']

  const buy = `${MAIN_BUTTON} w-full gap-2`
  return (
    <main className="mx-auto min-h-dvh max-w-7xl px-4 pb-24 sm:px-6">
      <section aria-label="Price" className="mt-2 grid grid-cols-1 overflow-hidden rounded-3xl bg-zinc-900/60 lg:min-h-[37.75rem] lg:grid-cols-[21rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col px-5 pb-2 pt-5 sm:px-8 lg:pb-8 lg:pr-4">
          <div className="-ml-1 flex"><Choices label="Price of" options={COINS} value={coin} onChange={select} /></div>
          <h1 className="mt-8 text-xl font-medium text-zinc-400">{priceHeading(coin)}</h1>
          <p className="mt-1 text-5xl font-semibold tabular-nums tracking-[-0.04em] text-zinc-50">{price != null ? show(price, coin) : '–'}</p>
          <p className="mt-2 flex min-h-7 items-baseline gap-2 text-lg tabular-nums"><Change value={change} /><span className="text-base text-zinc-500">{window_}</span></p>
          <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-1">
            <Stat label="Market cap">{coin === 'RATIO' ? (capRatio != null ? `${(capRatio * 100).toFixed(5)}% of BTC` : '–') : marketCap != null ? `$${formatBig(marketCap)}` : '–'}</Stat>
            <Stat label={supplyLabel}>{supplyText}</Stat>
            <Stat label="All-time high">{ath ? <>{show(ath.value, coin)} <span className="text-base font-normal text-zinc-500">{ath.day.slice(0, 4)}</span></> : '–'}</Stat>
          </dl>
          <div className="mt-8 lg:mt-auto">
            {coin === 'BTC'
              ? <a href={BUY_BTC} target="_blank" rel="noopener noreferrer nofollow" title="Opens SimpleSwap" className={buy}><AssetArt asset="BTC" className="size-7 rounded-full" size={28} />Buy BTC <span aria-hidden className="text-zinc-500">↗</span></a>
              : <Link href="/XCP" className={buy}><AssetArt asset="XCP" className="size-7 rounded-full" size={28} />Buy XCP</Link>}
          </div>
        </div>
        <div className="flex min-w-0 flex-col p-3 sm:p-5">
          <div className="flex items-center justify-between gap-1">
            {chartEvents.length > 0 ? (
              <button type="button" onClick={toggleMilestones} aria-pressed={annotations} className={`flex h-11 items-center gap-2 rounded-full px-3 font-medium transition-colors hover:text-zinc-100 ${annotations ? 'text-zinc-100' : 'text-zinc-500'}`}>
                {/* A sample of the thing being switched on, so the control shows its own effect. */}
                <span aria-hidden className="size-2 rounded-full transition-colors" style={{ backgroundColor: annotations ? MARKER_COLOR : '#52525b' }} />
                Milestones
              </button>
            ) : <span />}
            <Choices label="Time shown" options={WINDOWS.map((w) => [w.label, w.label] as const)} value={window_} onChange={setWindow} />
          </div>
          <div className="min-h-72 pt-4 lg:min-h-[32rem]">
            {isLoading && series.length === 0 ? null : <PriceChart data={series} coin={coin} events={annotations ? chartEvents : []} />}
          </div>
        </div>
      </section>

      {/* Where every milestone came from, shown along with them. */}
      {annotations && chartEvents.length > 0 && (
        <section aria-label="Milestones" className={`mt-4 ${PANEL}`}>
          <h2 className="px-2 pb-2 text-xl font-semibold text-zinc-100">Milestones</h2>
          <dl>
            {[...chartEvents].sort((a, b) => b.day.localeCompare(a.day)).map((e) => (
              <div key={e.day} className="flex flex-wrap items-baseline gap-x-4 rounded-xl px-2 py-2.5">
                <dt className="w-28 shrink-0 tabular-nums text-zinc-500">{e.when ?? e.day}</dt>
                <dd className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                  <span className="font-medium text-zinc-100">{e.label}</span>
                  {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 truncate text-zinc-400 underline-offset-4 hover:text-zinc-100 hover:underline">{e.note}</a> : <span className="min-w-0 truncate text-zinc-500">{e.note}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </main>
  )
}

const COINS = [['BTC', 'BTC'], ['XCP', 'XCP'], ['RATIO', 'XCP in BTC']] as const

/** The plotted value for a row: dollars for a coin, satoshis for the ratio. */
function valueOf(r: { xcp: number; btc: number }, coin: Coin): number {
  if (coin === 'BTC') return r.btc
  if (coin === 'XCP') return r.xcp
  return r.btc > 0 ? (r.xcp / r.btc) * SATS_PER_BTC : 0
}

/** Dollars at a sensible precision for either coin's magnitude. */
function usd(v: number): string {
  const places = v < 1 ? 4 : v < 1000 ? 2 : 0
  return `$${v.toLocaleString(undefined, { minimumFractionDigits: places, maximumFractionDigits: places })}`
}

/** Headline formatting — the ratio is satoshis, the coins are dollars. */
function show(v: number, coin: Coin): string {
  return coin === 'RATIO' ? `${Math.round(v).toLocaleString()} sats` : usd(v)
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-zinc-400">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums text-zinc-100">{children}</dd>
    </div>
  )
}

/**
 * A plain area chart — same visual grammar as the pool charts.
 *
 * Built ONCE and fed afterwards. Both `data` and `coin` change on every window
 * click, and having them in the effect's dependencies tore the whole chart
 * down and rebuilt it each time — a new canvas, a new ResizeObserver and a
 * fresh fitContent for what is really just a different set of points.
 */
