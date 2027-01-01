'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { AssetSelect } from '@/components/asset-select'
import { Panel, PanelSection, AmountField, AmountFoot, AssetChip, SelectAssetChip, FlipButton, BalancePresets, PriceLine, DetailRow as Row } from '@/components/ui/form-kit'
import { QuoteRing } from '@/components/ui/quote-ring'
import { FormNotice } from '@/components/ui/form-notice'
import { ConnectCTA } from '@/components/connect-cta'
import { useWallet } from '@/lib/wallet/wallet-context'
import { useCompose } from '@/lib/wallet/useCompose'
import { useBalance } from '@/lib/hooks/useBalance'
import { usePoolByPair } from '@/lib/hooks/usePools'
import { useMempool } from '@/lib/hooks/useMempool'
import {
  OTHER_POOL_FEE_BPS,
  quoteAfterMempool,
  XCP_POOL_FEE_BPS,
  type BookOrder as SimBookOrder,
} from '@xcp/wallet-sdk'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useDebounced } from '@/lib/hooks/useDebounced'
import { useXcpPrice, useBtcPrice, useFeeRate } from '@/lib/hooks/useNetworkInfo'
import { fetcher, counterpartyUrl } from '@/lib/api/client'
import { giveFor, poolGuess } from '@/lib/give-for'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { toBase, fromBase, fromBaseNumber, slippageMinimum, sanitizeAmountInput, fieldError, num, big, isPositive, DIVISIBLE_DECIMALS, ROUND_DOWN } from '@/utils/numeric'
import { COMPOSE_STATUS_LABELS } from '@/utils/constants'
import { parseRawInteger } from '@xcp/wallet-sdk/amounts'
import { poolReach } from '@/lib/pool-reach'
import { validExpiration, validFeeRate, validSlippage } from '@/utils/form-settings'

/**
 * Market swap against whichever venue is cheaper.
 *
 * The quote comes from Counterparty core's own `/pools/{give}/{get}/quote`,
 * which prices the AMM pool and the order book together and reports the
 * split — so this widget never routes anything itself, and the number on
 * screen is the number core will fill against.
 *
 * What gets composed is an ordinary DEX order with `get_quantity` set to the
 * quoted output minus slippage. That is what makes it a market order: core
 * fills against pool and book at once, and it either clears at the quoted
 * rate or better, or rests as an order rather than filling badly.
 */

/**
 * Core answers in two shapes, verified against the live node.
 *
 * When it can price the pair at all — pool OR resting orders on the matching
 * side — it returns the full set. When there is neither, it returns a stub
 * carrying only `message`. Both are 200s, so the shape is the signal.
 *
 * A pool is NOT required: of four pools on mainnet, book-only pairs quote
 * perfectly well and just come back with pool_exists false and book_output
 * populated. Restricting the picker to pooled assets would cut the surface
 * down to four pairs for no reason.
 */
interface Quote {
  estimated_output: number
  pool_output: number
  book_output: number
  book_orders_matched?: number
  /** Input not consumed by the quote, including deliberately refunded pool rounding dust. */
  give_remaining?: number
  /** Output over the amount ASKED for, so it understates a partial fill. Not used. */
  effective_price?: number
  /** Percentage, not a quantity. Zero for book fills, real for pool fills. */
  price_impact: number
  pool_exists?: boolean
  fee_bps?: number
  fee_amount?: number
  /** Present only on the stub shape: no pool and no orders either way. */
  message?: string
}

/** Ten-minute blocks — a minute-old quote is still fresh by chain time. */
const QUOTE_REFRESH_MS = 60_000
/** Re-quote before signing; abort if the rate slipped more than this. */
const STALE_QUOTE_TOLERANCE = 0.99
/** Long enough to finish typing a number, short enough to feel immediate. */
const QUOTE_DEBOUNCE_MS = 250
/** A composed order: a couple of inputs, an OP_RETURN and change. */
const ORDER_VBYTES = 250
/** Auto slippage's ceiling when nothing is pending: this trade's own impact
 *  is the only thing it has to allow for. */
const AUTO_SLIPPAGE_CAP = 5
/** ...and with the mempool counted, how far Auto may follow it. Past this the
 *  trade is not a market order any more. */
const AUTO_SLIPPAGE_MEMPOOL_CAP = 20

/** A resting order as `/orders/{a}/{b}` returns it: the fields the replay needs. */
interface CpBookOrder {
  give_asset: string
  get_asset: string
  give_quantity: number | string
  get_quantity: number | string
  give_remaining: number | string
  get_remaining: number | string
}

/** A raw quantity as bigint, whether it arrived as a digit string or a number. */
const rawBig = (v: number | string): bigint => parseRawInteger(v)

/** Trim the padding zeros off a fixed-decimal string before it enters a field. */
function trimZeros(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value
}

const fetchQuote = (url: string): Promise<Quote> =>
  fetcher(url).then((d) => {
    const result = (d as { result: Quote }).result
    if (!result.message) {
      parseRawInteger(result.estimated_output)
      parseRawInteger(result.pool_output)
      parseRawInteger(result.book_output)
      parseRawInteger(result.give_remaining ?? 0)
    }
    return result
  })

export function SwapWidget({
  giveAsset,
  getAsset,
  giveLabel,
  getLabel,
  onSelect,
  onFlip,
  side = 'buy',
  onNamePrice,
  seedAmount = '',
  slippage: setSlippage,
  slippageAuto,
  onAutoSlippage,
  feeRate,
  expiration,
}: {
  giveAsset: string
  getAsset: string
  giveLabel: string
  getLabel: string
  /** Which leg the picker is changing. */
  onSelect: (leg: 'give' | 'get', asset: string, longname: string | null) => void
  onFlip: () => void
  /** Which way the trade reads to whoever is making it. */
  side?: 'buy' | 'sell'
  /** Moves on to naming a price, where the form has that to offer. */
  onNamePrice?: () => void
  /** How much of what is being traded to open with. */
  seedAmount?: string
  /** The tolerance actually in force — already resolved from Auto upstream. */
  slippage: number
  slippageAuto: boolean
  /** Reports back what Auto should be for the quote currently on screen. */
  onAutoSlippage: (v: number) => void
  /** 0 means the network median at compose time. */
  feeRate: number
  expiration: number
}) {
  const { formatAmount, displayText, money, price: readPrice } = useDisplayPreferences()
  const { address } = useWallet()
  const { status: txStatus, error: txError, composeOrder, describe } = useCompose()
  const { xcpUsd } = useXcpPrice()
  const btcUsdPrice = useBtcPrice()
  const medianFeeRate = useFeeRate()
  /** Null until it is touched: what to open on can wait for a price. */
  const [draft, setDraft] = useState<{ typed: string; want: string | null } | null>(null)
  /** What was asked for, when the amount was typed on the other side. Null while the amount to give is the one typed. */
  const { typed, want } = draft ?? (side === 'buy' && seedAmount ? { typed: '', want: seedAmount } : { typed: seedAmount, want: null })
  const [priceMoved, setPriceMoved] = useState(false)
  const [selectorLeg, setSelectorLeg] = useState<'give' | 'get' | null>(null)
  /** Which way round the rate line reads: one of what is being traded, until it is tapped. Purely a display preference. */
  const [rateTurned, setRateTurned] = useState(false)
  const rateInverted = (side === 'buy') !== rateTurned
  /** When the quote on screen was fetched — drives the countdown ring. */
  const [lastQuoteAt, setLastQuoteAt] = useState<number | null>(null)

  // Each leg carries its OWN divisibility. Nothing is assumed about either
  // side — a pool can pair any two assets, and until a flag arrives the
  // conversion reports unknown and the form refuses to submit. A wrong guess
  // here is a 100-million-fold error, not a rounding one.
  const {
    info: giveInfo,
    error: giveInfoError,
    notFound: giveInfoNotFound,
  } = useAssetInfo(giveAsset || null)
  const {
    info: getInfo,
    error: getInfoError,
    notFound: getInfoNotFound,
  } = useAssetInfo(getAsset || null)
  const giveDivisible: boolean | undefined = giveInfo?.divisible
  const getDivisible: boolean | undefined = getInfo?.divisible
  const detailsUnavailableAsset =
    giveAsset && (!!giveInfoError || giveInfoNotFound)
      ? giveAsset
      : getAsset && (!!getInfoError || getInfoNotFound)
        ? getAsset
        : null

  const {
    balance,
    balanceNormalized,
    balanceError,
    balanceLoading,
    refreshBalance,
  } = useBalance(address, giveAsset)
  const balanceKnown = balance !== null && balanceNormalized !== null
  const { pool, isLoading: poolLoading } = usePoolByPair(giveAsset || null, getAsset || null)

  // Core only answers what an amount given brings, so an amount wanted is worked back to the amount to give, and everything after that is the same.
  const wantResult = toBase(want ?? '', getDivisible)
  const wantBase = want !== null && wantResult.ok && wantResult.base !== '0' ? wantResult.base : null
  const wantError = want !== null && want.trim() !== '' && !wantResult.ok ? wantResult.error : null
  const settledWant = useDebounced(wantBase, QUOTE_DEBOUNCE_MS)
  const { data: solved, error: solveError, isLoading: solveLoading } = useSWR(
    wantBase !== null && wantBase === settledWant && giveDivisible !== undefined && giveAsset && getAsset && !poolLoading ? ['give-for', giveAsset, getAsset, wantBase] : null,
    async () => {
      const wanted = parseRawInteger(wantBase!)
      const guess = pool ? poolGuess(wanted, rawBig(pool.asset_a === giveAsset ? pool.reserve_a_raw : pool.reserve_b_raw), rawBig(pool.asset_a === giveAsset ? pool.reserve_b_raw : pool.reserve_a_raw), OTHER_POOL_FEE_BPS) : null
      const give = await giveFor(wanted, guess ?? (giveDivisible ? 100_000_000n : 1n), async (quantity) => {
        const q = await fetchQuote(counterpartyUrl(`/pools/${giveAsset}/${getAsset}/quote?quantity=${quantity}`))
        return q.message ? { output: 0n, unused: 0n } : { output: rawBig(q.estimated_output), unused: rawBig(q.give_remaining ?? 0) }
      })
      return give === null ? null : give.toString()
    },
    { refreshInterval: QUOTE_REFRESH_MS, keepPreviousData: false },
  )
  /** Between typing what is wanted and knowing what it takes. */
  const solving = wantBase !== null && (wantBase !== settledWant || solveLoading || (solved === undefined && !solveError))
  const tooMuch = !solving && wantBase !== null && solved === null
  const amount = want === null ? typed : !solving && solved ? fromBase(solved, giveDivisible) : ''
  /** Types an amount to give, which takes over from any amount wanted. */
  const setAmount = (v: string) => { setDraft({ typed: v, want: null }); setPriceMoved(false) }
  const amountNum = num(amount)
  // Each leg converts with its own flag — a div/indiv pair uses both scales.
  const giveResult = toBase(amount, giveDivisible)
  const giveRaw = giveResult.ok ? giveResult.raw : 0
  const giveBase = giveResult.ok && giveResult.base !== '0' ? giveResult.base : null
  /** Accepted for this one amount, to swap all of it. Never carried over to another. */
  const [allowed, setAllowed] = useState<{ give: string; slippage: number } | null>(null)
  const slippage = allowed && allowed.give === giveBase ? Math.max(allowed.slippage, setSlippage) : setSlippage
  const amountError = !giveResult.ok && amount.trim() !== '' ? giveResult.error : null

  // Quote the number that was actually typed, not each keystroke on the way
  // to it: "1000" would otherwise fire four requests, three for amounts
  // nobody asked about, and late answers can land out of order.
  const debouncedRaw = useDebounced(giveBase, QUOTE_DEBOUNCE_MS)
  const quoteUrl =
    giveAsset && getAsset && giveBase !== null && giveBase === debouncedRaw
      ? counterpartyUrl(`/pools/${giveAsset}/${getAsset}/quote?quantity=${debouncedRaw}`)
      : null
  const { data: quote, error: quoteError, isValidating, mutate: mutateQuote } = useSWR<Quote>(quoteUrl, fetchQuote, {
    refreshInterval: QUOTE_REFRESH_MS,
    keepPreviousData: false,
    onSuccess: () => setLastQuoteAt(Date.now()),
  })
  /**
   * The figures on screen don't describe what's typed — either a request is
   * in flight, or the amount has moved on and its quote hasn't been asked for
   * yet. Both cases must dim the output; showing a crisp number priced from a
   * different amount is the one thing this form must never do.
   */
  const staleQuote = isValidating || solving || giveBase !== debouncedRaw

  const outRaw = quote?.estimated_output ?? 0
  const out = fromBaseNumber(outRaw, getDivisible)

  /** One leg still to choose — the form is incomplete rather than wrong. */
  const incomplete = !giveAsset || !getAsset
  // Any asset can be picked, including ones with nothing to trade against —
  // the form explains the problem rather than hiding the option. Two empty
  // legs are not "the same asset", so this only applies once both are set.
  const samePair = !incomplete && giveAsset === getAsset
  const noMarket = !samePair && !!quote?.message
  // Core knows the pair but couldn't fill anything at this size.
  const noLiquidity =
    !detailsUnavailableAsset && !samePair && !quote?.message && !!quote && outRaw === 0 && giveRaw > 0
  // A book-only route can genuinely run dry mid-fill. When the pool contributes,
  // Core deliberately trims the input to the cheapest quantity that produces the
  // same integer output; its tiny give_remaining is refunded rounding dust, not a
  // liquidity shortfall (for example 0.00001164 token on a one-token live quote).
  const unfilledRaw = quote?.give_remaining ?? 0
  const partial = outRaw > 0 && unfilledRaw > 0 && (quote?.pool_output ?? 0) === 0
  const filledRaw = Math.max(0, giveRaw - unfilledRaw)
  const blocked = samePair || noMarket || noLiquidity

  const busy = txStatus === 'composing' || txStatus === 'signing' || txStatus === 'broadcasting'
  const insufficient = balanceKnown && big(amount).isGreaterThan(big(balanceNormalized))
  const [preparing, setPreparing] = useState(false)
  const intentVersion = useRef(0)
  useEffect(() => { intentVersion.current++ }, [giveAsset, getAsset, amount, want, slippage, expiration, feeRate, address, giveDivisible, getDivisible])
  const settingsValid = validFeeRate(feeRate) && validExpiration(expiration) && validSlippage(slippage)
  const ready =
    !!giveAsset &&
    !!getAsset &&
    giveResult.ok &&
    giveRaw > 0 &&
    !solving &&
    !wantError &&
    outRaw > 0 &&
    getDivisible !== undefined &&
    !busy &&
    !preparing &&
    !staleQuote &&
    settingsValid &&
    balanceKnown &&
    !insufficient &&
    !blocked

  const poolShare = outRaw > 0 ? ((quote?.pool_output ?? 0) / outRaw) * 100 : 0
  // Only an XCP leg can be priced in dollars from what this form knows. A
  // pair with no XCP side simply shows no fiat rather than inventing a route
  // through one.
  const xcpLeg = giveAsset === 'XCP' ? amountNum : getAsset === 'XCP' ? out : null
  const legUsd = xcpUsd && xcpLeg != null ? xcpLeg * xcpUsd : null
  const usdLabel = legUsd ? money(legUsd) : undefined

  /**
   * The rate, priced off what actually FILLS.
   *
   * Core's own `effective_price` divides by the amount ASKED for, so on a
   * partial fill it reports a rate nobody can get.
   */
  const filledGive = fromBaseNumber(filledRaw, giveDivisible) || amountNum
  const reserves = !pool ? null : pool.asset_a === giveAsset ? { give: pool.reserve_a, get: pool.reserve_b } : { give: pool.reserve_b, get: pool.reserve_a }
  /** Before an amount is typed, what the pool trades at. */
  const rate = out > 0 && filledGive > 0 ? out / filledGive : giveBase === null && !solving && reserves && num(reserves.give) > 0 ? num(reserves.get) / num(reserves.give) : null
  /** Prices in XCP and BTC carry eight decimals here as everywhere else; rounded shorter, two different ones read the same. */
  const each = (value: number, name: string, label: string) => (name === 'XCP' || name === 'BTC') && value < 1 ? readPrice(value, name).number + ' ' + readPrice(value, name).unit : `${formatAmount(value)} ${label}`
  const rateText =
    rate === null
      ? null
      : rateInverted
        ? `${getLabel.length > 8 ? 'Each' : `1 ${getLabel} =`} ${each(1 / rate, giveAsset, giveLabel)}`
        : `${giveLabel.length > 8 ? 'Each' : `1 ${giveLabel} =`} ${each(rate, getAsset, getLabel)}`
  // A unit price in dollars is only knowable through the XCP leg. With no XCP
  // on either side there is no route to a rate this form can vouch for, so it
  // shows none rather than inventing one.
  const giveUnitUsd =
    xcpUsd == null
      ? null
      : giveAsset === 'XCP'
        ? xcpUsd
        : getAsset === 'XCP' && rate
          ? rate * xcpUsd
          : null
  const getUnitUsd =
    xcpUsd == null
      ? null
      : getAsset === 'XCP'
        ? xcpUsd
        : giveAsset === 'XCP' && rate
          ? xcpUsd / rate
          : null
  const rateBaseUsd = rateInverted ? getUnitUsd : giveUnitUsd

  // Named and graded rather than buried in the receipt: below 3% it is noise,
  // and past 5% it is the single most important number on the card.
  const impact = quote?.price_impact ?? 0

  /** Estimate only — the true size is known after compose. The RATE is exact. */
  const effectiveFeeRate = feeRate || medianFeeRate
  const txFeeUsd =
    effectiveFeeRate != null && btcUsdPrice
      ? ((effectiveFeeRate * ORDER_VBYTES) / 1e8) * btcUsdPrice
      : null
  const impactTone =
    impact >= 5 ? 'text-red-400' : impact >= 3 ? 'text-amber-400' : 'text-zinc-400'

  /**
   * What is already in line ahead of this trade.
   *
   * Core's quote reflects the confirmed state only, and says so: "actual
   * execution may differ if trades confirm before yours." Those trades are
   * not a mystery — the pending orders on the pair are in the mempool feed
   * this site already polls — so the same-direction ones are replayed through
   * Core's own quote algorithm (the SDK's pool quote) ahead of this order, and what
   * they leave is what Auto slippage has to cover. Priced off the confirmed
   * quote alone, a market order missed its price whenever they confirmed
   * first, and rested for a block instead of filling: a network fee for
   * nothing.
   */
  const { entries: mempoolEntries } = useMempool('order')
  const pendingAhead = useMemo(
    () =>
      giveAsset && getAsset && giveAsset !== getAsset
        ? mempoolEntries
            .filter(
              (e) =>
                e.give_asset === giveAsset &&
                e.get_asset === getAsset &&
                e.give_quantity != null &&
                e.give_quantity > 0
            )
            .map((e) => rawBig(e.give_quantity as number))
        : [],
    [mempoolEntries, giveAsset, getAsset]
  )
  // The resting book exists here only to be replayed through, so it is
  // fetched only while there is something pending to replay.
  const { data: restingBook, error: restingBookError } = useSWR<SimBookOrder[]>(
    pendingAhead.length > 0
      ? counterpartyUrl(`/orders/${getAsset}/${giveAsset}?status=open&limit=1000`)
      : null,
    (url: string) =>
      fetcher(url).then((d) =>
        ((d as { result?: CpBookOrder[] }).result ?? [])
          .filter((o) => o.give_asset === getAsset && o.get_asset === giveAsset)
          .map((o) => ({
            giveQuantity: rawBig(o.give_quantity),
            getQuantity: rawBig(o.get_quantity),
            giveRemaining: rawBig(o.give_remaining),
            getRemaining: rawBig(o.get_remaining),
          }))
      ),
    { refreshInterval: 60_000, shouldRetryOnError: false }
  )
  // Null while the inputs are loading or when nothing is pending. A book that
  // failed to load counts as empty: the pool then absorbs every pending
  // order, which overstates the drop, and overstating is the safe direction
  // for a tolerance.
  const replayMempool = () => {
    if (pendingAhead.length === 0 || giveRaw <= 0 || poolLoading) return null
    const book = restingBook ?? (restingBookError ? [] : undefined)
    if (book === undefined) return null
    const simPool =
      pool && pool.reserve_a_raw > 0 && pool.reserve_b_raw > 0
        ? {
            reserveIn: rawBig(pool.asset_a === giveAsset ? pool.reserve_a_raw : pool.reserve_b_raw),
            reserveOut: rawBig(pool.asset_a === giveAsset ? pool.reserve_b_raw : pool.reserve_a_raw),
            feeBps:
              quote?.fee_bps ??
              (giveAsset === 'XCP' || getAsset === 'XCP' ? XCP_POOL_FEE_BPS : OTHER_POOL_FEE_BPS),
          }
        : null
    if (!simPool && book.length === 0) return null
    return quoteAfterMempool({ pool: simPool, book }, pendingAhead, rawBig(giveBase!))
  }
  const mempoolQuote = replayMempool()
  const mempoolDrop = mempoolQuote?.dropPercent ?? 0
  // Core's quote, scaled by what the replay says the mempool leaves of it.
  // Scaled rather than used directly so any drift between the port and the
  // node cancels out: the number the user sees stays anchored to Core's.
  const afterMempoolRaw =
    mempoolQuote && mempoolQuote.baseline > 0n && outRaw > 0
      ? Number((rawBig(outRaw) * mempoolQuote.output) / mempoolQuote.baseline)
      : null
  const minReceivedRaw = slippageMinimum(outRaw, slippage)
  const poolSide = pool && { feeBps: quote?.fee_bps ?? (giveAsset === 'XCP' || getAsset === 'XCP' ? XCP_POOL_FEE_BPS : OTHER_POOL_FEE_BPS),
    reserveIn: rawBig(pool.asset_a === giveAsset ? pool.reserve_a_raw : pool.reserve_b_raw), reserveOut: rawBig(pool.asset_a === giveAsset ? pool.reserve_b_raw : pool.reserve_a_raw) }
  const reach = poolSide && quote && giveBase !== null && !staleQuote && !partial && validSlippage(slippage)
    ? poolReach(poolSide, { give: rawBig(giveBase), out: rawBig(outRaw), poolOut: rawBig(quote.pool_output), min: rawBig(minReceivedRaw) }) : null
  // The guarantee row is above what the mempool leaves: this order, as priced,
  // rests instead of filling if the pending ones confirm first.
  const minBelowMempool = afterMempoolRaw !== null && num(minReceivedRaw) > afterMempoolRaw

  /**
   * What Auto slippage should be for THIS trade.
   *
   * A fixed tolerance is wrong in both directions — 1% abandons a large trade
   * whose own impact exceeds it, and is needlessly loose on a small one. The
   * reasoning: whatever is already pending ahead of this trade, plus room for
   * one more taker of roughly your size — which moves the price by about what
   * your own trade moves it. Floored at 0.5% because below pool-fee territory
   * it is noise. The impact share is capped at 5% as it always was; the
   * mempool share is allowed through, because it is not a guess, up to the
   * point where this stops being a market order.
   */
  const neededSlippage =
    quote && outRaw > 0
      ? Math.min(
          AUTO_SLIPPAGE_MEMPOOL_CAP,
          Math.max(0.5, Math.ceil((Math.min(impact, AUTO_SLIPPAGE_CAP) + mempoolDrop) * 10) / 10)
        )
      : 1
  useEffect(() => {
    onAutoSlippage(neededSlippage)
  }, [neededSlippage, onAutoSlippage])

  // Flipping carries the quote into the pay field, so "sell what I was about
  // to buy" is one click rather than retyping the number.
  const flip = () => {
    // Carried across as an exact decimal string in the RECEIVING asset's
    // scale — it becomes the pay amount, and re-encoding a float here is
    // how an indivisible amount picks up a fraction it can never have.
    if (outRaw > 0) setAmount(fromBase(outRaw, getDivisible))
    onFlip()
    setPriceMoved(false)
  }

  const submit = async () => {
    if (!ready || !quote || !quoteUrl) return
    const version = intentVersion.current
    setPreparing(true)
    // Re-quote at the last moment: a quote up to a minute old is fine to show
    // but not to sign against, and a pool that moved under us should stop the
    // trade rather than silently fill worse.
    let fresh = quote
    try {
      fresh = await fetchQuote(quoteUrl)
      if (version !== intentVersion.current) return
      mutateQuote(fresh, { revalidate: false })
      if (fresh.message || parseRawInteger(fresh.estimated_output) < parseRawInteger(minReceivedRaw) || fresh.estimated_output / quote.estimated_output < STALE_QUOTE_TOLERANCE) {
        setPriceMoved(true)
        return
      }
    } catch {
      setPriceMoved(true)
      return
    } finally {
      setPreparing(false)
    }
    setPriceMoved(false)
    if (!giveResult.ok) return
    describe(side === 'buy'
      ? { kind: 'buy', through: 'order', asset: getAsset, label: getLabel, amount: out, money: { amount: filledGive, label: giveLabel } }
      : { kind: 'sell', through: 'order', asset: giveAsset, label: giveLabel, amount: filledGive, money: { amount: out, label: getLabel } })
    // Base units cross as exact digit strings: above 2^53 a JS number cannot
    // hold a quantity, and this is the value being signed.
    composeOrder({
      give_asset: giveAsset,
      give_quantity: giveResult.base,
      get_asset: getAsset,
      // Keep the exact floor the user reviewed; a refetch cannot lower it.
      get_quantity: minReceivedRaw,
      expiration,
      fee_rate: feeRate || undefined,
    })
  }

  /**
   * Share-of-balance shortcuts.
   *
   * Gated on divisibility being KNOWN, not defaulted: 25% of 3 indivisible
   * units is 0.75, which has to floor to 0 rather than write a fraction of a
   * thing that has none. Rounding is DOWN for the same reason Max is exact —
   * a preset must never propose spending more than is held.
   */
  const setPercent = (pct: number) => {
    if (giveDivisible === undefined || balanceNormalized === null) return
    const share = big(balanceNormalized).times(pct).dividedBy(100)
    setAmount(trimZeros(share.toFixed(giveDivisible ? DIVISIBLE_DECIMALS : 0, ROUND_DOWN)))
  }
  const presetRow =
    address && giveDivisible !== undefined && isPositive(balanceNormalized) ? (
      <BalancePresets onPick={setPercent} />
    ) : undefined

  const giveChip = giveAsset ? (
    <AssetChip asset={giveAsset} label={giveLabel} onClick={() => setSelectorLeg('give')} />
  ) : (
    <SelectAssetChip onClick={() => setSelectorLeg('give')} />
  )
  const getChip = getAsset ? (
    <AssetChip asset={getAsset} label={getLabel} onClick={() => setSelectorLeg('get')} />
  ) : (
    <SelectAssetChip onClick={() => setSelectorLeg('get')} />
  )

  return (
    <>
      <Panel>
        <PanelSection>
          <AmountField
            label={side === 'sell' ? 'You sell' : 'You pay'}
            value={amount}
            shown={want === null || amountNum < 1 ? undefined : formatAmount(amountNum)}
            dim={solving && amount !== ''}
            onChange={(v) => setAmount(sanitizeAmountInput(v))}
            error={amountError ? fieldError(amountError, giveAsset) : null}
            chip={giveChip}
            meta={presetRow}
            sub={
              <AmountFoot
                left={usdLabel}
                right={address && giveAsset ? (
                  balanceKnown ? (
                    // Click-to-fill, exact: balanceNormalized is the string the
                    // API gave, so Max never round-trips through a float.
                    <button type="button" onClick={() => setAmount(balanceNormalized)} className={`transition-colors hover:text-zinc-100 ${insufficient ? 'text-red-400' : ''}`}>
                      Balance {formatAmount(balance)}
                    </button>
                  ) : <>Balance {balanceLoading ? 'loading…' : 'unavailable'}</>
                ) : null}
              />
            }
          />
        </PanelSection>

        <FlipButton onClick={flip} />

        <PanelSection>
          <AmountField
            label="You get"
            value={want ?? (outRaw > 0 ? trimZeros(fromBase(outRaw, getDivisible)) : '')}
            shown={want === null && out >= 1 ? formatAmount(out) : undefined}
            onChange={(v) => { setDraft({ typed, want: sanitizeAmountInput(v) }); setPriceMoved(false) }}
            dim={want === null && staleQuote && out > 0}
            error={wantError ? fieldError(wantError, getAsset) : null}
            chip={getChip}
            sub={
              <AmountFoot
                left={<>{usdLabel}{impact >= 3 && outRaw > 0 && <span className={`font-medium ${impactTone}`} title="How far a trade this size moves the price against you"> −{impact.toFixed(1)}%</span>}</>}
                right={quote && outRaw > 0 && !staleQuote ? (
                  <span className={minBelowMempool ? 'text-red-400' : undefined} title={`Never less than this, with ${slippage}% slippage`}>
                    Min {displayText(big(fromBase(minReceivedRaw, getDivisible)).toFormat())}
                  </span>
                ) : null}
              />
            }
          />
        </PanelSection>

        {(rateText || pool || giveBase !== null) && (
          <PriceLine
            aside={
              <>
                {mempoolQuote && mempoolDrop >= 3 && <span className="font-medium text-amber-400">{mempoolQuote.pendingCount} ahead of you</span>}
                {giveBase !== null && <QuoteRing periodMs={QUOTE_REFRESH_MS} lastUpdated={lastQuoteAt} fetching={staleQuote} />}
              </>
            }
            details={quote && outRaw > 0 ? (
              <>
                {quote.pool_exists && <Row label="Price impact" tone={impact >= 5 ? 'danger' : impact >= 3 ? 'warn' : undefined}>{impact.toFixed(1)}%</Row>}
                <Row label="From">
                  {poolShare >= 99.5
                    ? 'Liquidity pool'
                    : poolShare <= 0.5
                      ? quote.book_orders_matched ? `${quote.book_orders_matched} open ${quote.book_orders_matched === 1 ? 'order' : 'orders'}` : 'Open orders'
                      : `${poolShare.toFixed(0)}% pool, ${(100 - poolShare).toFixed(0)}% open orders`}
                </Row>
                {/* Counterparty charges 0.5% on a pool with an XCP leg and 1% on
                    any other pair, so the rate is worth stating rather than
                    leaving as a silent difference between two markets. */}
                {quote.fee_bps != null && poolShare > 0.5 && <Row label="Pool fee">{(quote.fee_bps / 100).toFixed(quote.fee_bps % 100 === 0 ? 0 : 1)}%</Row>}
                {effectiveFeeRate != null && (
                  <Row label="Network fee">
                    {txFeeUsd != null ? <>{money(txFeeUsd)} <span className="text-zinc-400">at {effectiveFeeRate} sat/vB</span></> : `${effectiveFeeRate} sat/vB`}
                  </Row>
                )}
                {mempoolQuote && <Row label="Trades ahead">{mempoolQuote.pendingCount}{mempoolDrop > 0 && `, −${mempoolDrop.toFixed(1)}%`}</Row>}
                {afterMempoolRaw !== null && <Row label="After them">≈ {formatAmount(fromBaseNumber(afterMempoolRaw, getDivisible))} {getLabel}</Row>}
                <Row label="Max slippage">{slippage}%{slippageAuto && slippage === setSlippage && <span className="text-zinc-400"> auto</span>}</Row>
              </>
            ) : undefined}
          >
            {rateText ? (
              <button type="button" onClick={() => setRateTurned((v) => !v)} aria-label="Show the price the other way round" className="block max-w-full truncate underline-offset-2 transition-colors hover:text-zinc-50 focus-visible:text-zinc-50 focus-visible:underline focus-visible:outline-none">
                {rateText}
                {rateBaseUsd !== null && <span className="text-zinc-400 max-sm:hidden"> ({money(rateBaseUsd, true)})</span>}
              </button>
            ) : staleQuote && giveBase !== null ? <span className="text-zinc-400">Getting price…</span> : null}
          </PriceLine>
        )}

        <PanelSection bare className="space-y-2">
          {minBelowMempool && (
            <FormNotice tone="warn">May not fill: trades ahead of yours</FormNotice>
          )}
          {tooMuch && (
            <FormNotice tone="info" action={onNamePrice && { label: 'Set a price', onClick: onNamePrice }}>Not enough on offer</FormNotice>
          )}
          {(quoteError || solveError) && !quote && (
            <FormNotice tone="error">No price right now</FormNotice>
          )}
          {detailsUnavailableAsset && (
            <FormNotice tone="error">{detailsUnavailableAsset} didn’t load</FormNotice>
          )}
          {samePair && (
            <FormNotice tone="error">Pick two different assets</FormNotice>
          )}
          {noMarket && (
            <FormNotice tone="info" action={onNamePrice && { label: 'Set a price', onClick: onNamePrice }}>No offers</FormNotice>
          )}
          {noLiquidity && (
            <FormNotice tone="info" action={onNamePrice && { label: 'Set a price', onClick: onNamePrice }}>No offers for this amount</FormNotice>
          )}
          {partial && (
            <FormNotice tone="warn">Only enough on offer for {formatAmount(fromBaseNumber(filledRaw, giveDivisible))} of {formatAmount(amountNum)} {giveLabel}</FormNotice>
          )}
          {reach != null && reach.waits > 0n && giveBase !== null && (
            <FormNotice tone="warn" action={validSlippage(reach.needs) && { label: `Use ${reach.needs}%`, onClick: () => setAllowed({ give: giveBase, slippage: reach.needs }) }}>
              {slippage}% slippage covers {formatAmount(fromBaseNumber(Number(rawBig(giveBase) - reach.waits), giveDivisible))} of {formatAmount(amountNum)} {giveLabel}
            </FormNotice>
          )}
          {!settingsValid && <FormNotice tone="error">Check settings</FormNotice>}
          {priceMoved && (
            <FormNotice tone="warn">Price changed</FormNotice>
          )}
          {balanceError && (
            <FormNotice tone="error" action={{ label: 'Retry', onClick: () => void refreshBalance() }}>Balance didn’t load</FormNotice>
          )}
          {txError && <FormNotice tone="error">{txError}</FormNotice>}
          {/* The button says what is actually stopping the trade. A disabled
              control with a generic label makes the visitor hunt the card for
              the reason; naming it here means there is nothing to hunt for.
              Past 5% impact it turns red and asks for the press again — the
              trade is allowed, but not on the quiet default styling. */}
          <ConnectCTA
            onClick={submit}
            disabled={!ready}
            tone={incomplete || blocked ? 'muted' : (impact >= 5 && ready) || side === 'sell' ? 'sell' : 'primary'}
          >
            {busy
              ? COMPOSE_STATUS_LABELS[txStatus] ?? 'Working…'
              : incomplete
                ? 'Pick an asset'
                : blocked
                  ? 'Pick two assets'
                  : giveBase === null && !solving && !tooMuch
                    ? 'Enter an amount'
                    : balanceError && !balanceKnown
                      ? 'Balance unavailable'
                      : tooMuch
                        ? 'Not enough on offer'
                        : insufficient
                          ? `Not enough ${giveLabel}`
                          : staleQuote && outRaw === 0
                            ? 'Getting price…'
                            : !balanceKnown
                              ? 'Checking balance…'
                              : impact >= 5
                                ? `${side === 'sell' ? 'Sell' : 'Buy'} anyway, −${impact.toFixed(1)}%`
                                : side === 'sell' ? `Sell ${giveLabel}` : `Buy ${getLabel}`}
          </ConnectCTA>
        </PanelSection>
      </Panel>

      <AssetSelect
        open={selectorLeg !== null}
        onOpenChange={(o) => setSelectorLeg(o ? selectorLeg : null)}
        onSelect={(a, longname) => selectorLeg && onSelect(selectorLeg, a, longname)}
        // Paid with or paid in, against what is being bought or sold.
        source={(selectorLeg === 'give') === (side === 'buy') ? 'money' : side === 'sell' && address ? 'holdings' : 'pairs'}
        bitcoin
      />
    </>
  )
}
