'use client'

import { useState } from 'react'
import { AssetSelect } from '@/components/asset-select'
import { Panel, PanelSection, AmountField, AmountFoot, AssetChip, SelectAssetChip, FlipButton, MiniChip, BalancePresets, PriceRow } from '@/components/ui/form-kit'
import { FormNotice, TxBroadcast } from '@/components/ui/form-notice'
import { ConnectCTA } from '@/components/connect-cta'
import { useWallet } from '@/lib/wallet/wallet-context'
import { useCompose } from '@/lib/wallet/useCompose'
import { useBalance } from '@/lib/hooks/useBalance'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { usePairStats } from '@/lib/hooks/usePairStats'
import { useOrderBook } from '@/lib/hooks/useOrderBook'
import { useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { toBase, totalToBase, fromBase, sanitizeAmountInput, rawErrorMessage, big, num, isPositive, DIVISIBLE_DECIMALS, ROUND_DOWN } from '@/utils/numeric'
import { validExpiration } from '@/utils/form-settings'
import { COMPOSE_STATUS_LABELS } from '@/utils/constants'

/**
 * A resting order at a price you pick.
 *
 * The same two amounts as a trade at the market price, with the price each
 * under them, so changing between the two moves nothing. The shortcuts beside
 * it are the prices that already exist, so nobody has to copy one across.
 */

/** Roughly how long an order stays open, at ten minutes a block. */
function waitingTime(blocks: number): string | null {
  if (!validExpiration(blocks)) return null
  const days = Math.round(blocks / 144)
  return days < 1 ? 'a few hours' : days < 14 ? `${days} ${days === 1 ? 'day' : 'days'}` : `${Math.round(days / 7)} weeks`
}

export function LimitWidget({
  asset,
  assetLabel,
  onAssetChange,
  quoteAsset,
  quoteLabel,
  onMoney,
  onFlip,
  side,
  expiration,
  poolPrice = null,
  seedPrice,
  seedAmount,
}: {
  asset: string
  /** Route-resolved name — a subasset's longname where it has one. */
  assetLabel: string
  onAssetChange: (asset: string, longname: string | null) => void
  quoteAsset: string
  quoteLabel: string
  /** Opens the choice of what to price it in. */
  onMoney?: () => void
  /** Turns the trade round. */
  onFlip?: () => void
  side: 'buy' | 'sell'
  expiration: number
  /** What the pair's pool would trade one at right now, fee included. Orders fill from it too. */
  poolPrice?: number | null
  /**
   * Opening values, from a link that already named the trade — clicking a
   * resting order in Explore, or an old /trade/PAIR?price=…&amount=… link.
   *
   * Seeds, not controlled values: they initialise state once and the form
   * owns it afterwards, so typing over them is not fought by the URL.
   */
  seedPrice?: string
  seedAmount?: string
}) {
  const { formatAmount, money } = useDisplayPreferences()
  const { address } = useWallet()
  const { status: txStatus, txid, error: txError, composeOrder, reset } = useCompose()
  const { xcpUsd } = useXcpPrice()
  /**
   * URL seeds remain visible drafts and pass the same validation as typing.
   */
  const [price, setPrice] = useState(() => sanitizeAmountInput(seedPrice ?? ''))
  /** Null until it is touched, when things that come whole start at one. */
  const [draftAmount, setTypedAmount] = useState<string | null>(() => seedAmount == null && seedPrice == null ? null : sanitizeAmountInput(seedAmount ?? ''))
  /** The other side of the trade, when that is the one that was typed. Null while the amount is. */
  const [typedTotal, setTypedTotal] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)

  // A missing pair is a normal state here: this order may create it. Read the
  // optional last price without the combined market hook's asset/holder calls,
  // and do not retry an expected 404 in the background.
  const { data: pairData } = usePairStats(asset ? `${asset}_${quoteAsset}` : '', {
    shouldRetryOnError: false,
  })
  // Divisibility belongs to each asset, not to a market. A limit order may be
  // the first event that creates a pair, so a 404 from /pair is expected and
  // must not prevent either leg from resolving.
  const {
    info: baseInfo,
    error: baseInfoError,
    notFound: baseInfoNotFound,
  } = useAssetInfo(asset || null)
  const {
    info: quoteInfo,
    error: quoteInfoError,
    notFound: quoteInfoNotFound,
  } = useAssetInfo(quoteAsset && quoteAsset !== 'XCP' ? quoteAsset : null)
  // useOrderBook takes the display market ("BASE/QUOTE") and reverses it
  // itself for core — the underscore slug is the site's own URL format.
  const { bids, asks } = useOrderBook(asset ? `${asset}/${quoteAsset}` : '')
  const baseDivisible: boolean | undefined = baseInfo?.divisible
  const quoteDivisible: boolean | undefined =
    quoteAsset === 'XCP' ? true : quoteInfo?.divisible

  const typedAmount = draftAmount ?? (baseDivisible === false ? '1' : '')
  /** One of a thing that comes whole: its price is the whole trade, so it is asked for once. */
  const single = baseDivisible === false && typedTotal === null && typedAmount.trim() === '1'

  /**
   * An asset can't be its own market. Reachable straight from the URL —
   * /limit/XCP takes XCP as the base and the default XCP quote — which
   * rendered "Price · XCP per XCP" and an order that could never match.
   */
  const samePair = !!asset && asset === quoteAsset

  // Book entries carry formatted decimal strings, not numbers.
  const bookPrice = (v: string | undefined) => (isPositive(v) ? v! : null)
  const bestBid = bookPrice(bids?.[0]?.pricePlain ?? bids?.[0]?.price)
  const bestAsk = bookPrice(asks?.[0]?.pricePlain ?? asks?.[0]?.price)
  const lastPrice = pairData?.last_price ?? null

  const typedTotalResult = toBase(typedTotal ?? '', quoteDivisible)
  /** As many as the typed total covers at this price. */
  const amount = typedTotal === null ? typedAmount
    : typedTotalResult.ok && isPositive(typedTotal) && isPositive(price) && toBase(price, true).ok && baseDivisible !== undefined
      ? big(big(typedTotal).dividedBy(big(price)).toFixed(baseDivisible ? DIVISIBLE_DECIMALS : 0, ROUND_DOWN)).toFixed()
      : ''
  /** Types an amount, which takes over from any total. */
  const setAmount = (v: string) => { setTypedAmount(v); setTypedTotal(null) }
  const priceNum = num(price)
  const amountNum = num(amount)
  const total = num(big(price).times(big(amount)))

  // Buying spends the quote asset, selling spends the base.
  const spendAsset = side === 'buy' ? quoteAsset : asset
  const {
    balance,
    balanceNormalized,
    balanceError,
    balanceLoading,
    refreshBalance,
  } = useBalance(address, spendAsset)
  const balanceKnown = balance !== null && balanceNormalized !== null

  const amountResult = toBase(amount, baseDivisible)
  const priceResult = toBase(price, true)
  const totalResult = totalToBase(price, amount, quoteDivisible, side === 'sell' ? 'ceil' : 'floor')
  const inputError =
    typedTotal === null && !amountResult.ok && amount.trim() !== ''
      ? { error: amountResult.error, asset }
      : !totalResult.ok && price.trim() !== '' && amount.trim() !== ''
        ? { error: totalResult.error, asset: quoteAsset }
        : null
  const inputDetailsUnavailable =
    inputError?.error === 'unknown-divisibility' &&
    ((inputError.asset === asset && (!!baseInfoError || baseInfoNotFound)) ||
      (inputError.asset === quoteAsset && (!!quoteInfoError || quoteInfoNotFound)))

  const busy = txStatus === 'composing' || txStatus === 'signing' || txStatus === 'broadcasting'
  const insufficient = balanceKnown && big(side === 'buy' && totalResult.ok ? fromBase(totalResult.base, quoteDivisible) : amount).isGreaterThan(big(balanceNormalized))
  const ready =
    !!asset &&
    !samePair &&
    validExpiration(expiration) &&
    priceResult.ok &&
    priceNum > 0 &&
    amountResult.ok &&
    amountResult.raw > 0 &&
    totalResult.ok &&
    totalResult.raw > 0 &&
    !busy &&
    balanceKnown &&
    !insufficient

  const totalUsd = xcpUsd && quoteAsset === 'XCP' ? total * xcpUsd : null

  const submit = () => {
    if (!ready || !amountResult.ok || !totalResult.ok) return
    // Each leg carries its own scale: the base amount in the base asset's,
    // the total in the quote asset's. Mixing them is the div/indiv bug.
    if (side === 'buy') {
      composeOrder({
        give_asset: quoteAsset,
        give_quantity: totalResult.base,
        get_asset: asset,
        get_quantity: amountResult.base,
        expiration,
      })
    } else {
      composeOrder({
        give_asset: asset,
        give_quantity: amountResult.base,
        get_asset: quoteAsset,
        get_quantity: totalResult.base,
        expiration,
      })
    }
  }

  /** With nobody on the other side, the last sale, unless an offer now open has already gone past it. */
  const going = (rival: string | null) =>
    rival && (!lastPrice || (side === 'buy' ? big(rival).gt(lastPrice) : big(rival).lt(lastPrice))) ? rival : lastPrice

  // "Market" takes the price that would fill now; the offsets step away from
  // it in the direction that rests rather than crosses.
  // Guarded on samePair too: a self-pair has no real book, but the API still
  // answers with a nominal price, and offering "Market" off that number would
  // populate the field with something meaningless.
  const marketPrice = samePair ? null : side === 'buy' ? bestAsk ?? going(bestBid) : bestBid ?? going(bestAsk)

  /**
   * Share-of-balance quick fill for the Amount field.
   *
   * The percentage is always a share of what you SPEND, but the field it
   * fills is always the base amount — and on a buy those are different
   * assets. Selling 50% means half your PEPECASH; buying 50% means half your
   * XCP, which only becomes an amount once there is a price to divide by.
   * That is why the buy side is gated on price and the sell side is not.
   *
   * Rounds DOWN, and refuses to guess at divisibility: 25% of 3 indivisible
   * units is 0.75, which has to floor rather than write a fraction of a thing
   * that has none. Max on a sell takes the balance string as given, so it
   * agrees exactly with the Available button beside it.
   */
  const canPreset =
    !!address &&
    baseDivisible !== undefined &&
    isPositive(balanceNormalized) &&
    (side === 'sell' || (priceResult.ok && priceResult.base !== '0'))
  const applyBalancePreset = (pct: number) => {
    if (!canPreset || balanceNormalized === null) return
    if (side === 'sell' && pct === 100) {
      setAmount(balanceNormalized)
      return
    }
    const spend = big(balanceNormalized).times(pct).dividedBy(100)
    const next = side === 'buy' ? spend.dividedBy(big(price)) : spend
    const fixed = next.toFixed(baseDivisible ? DIVISIBLE_DECIMALS : 0, ROUND_DOWN)
    setAmount(fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed)
  }
  const applyOffset = (pct: number) => {
    if (!marketPrice) return
    // Exact: the offset is applied to the book price without a float multiply.
    const fraction = big(pct).dividedBy(100)
    const adjusted = big(marketPrice).times(side === 'buy' ? big(1).minus(fraction) : big(1).plus(fraction))
    setPrice(adjusted.toFixed(DIVISIBLE_DECIMALS, 1).replace(/\.?0+$/, ''))
  }

  /** Whether a price this good is already on offer, which is the thing a price is judged by. */
  const against = side === 'buy' ? [bestAsk, poolPrice] : [bestBid, poolPrice]
  const crosses = against.some((p) => p != null && (side === 'buy' ? big(price).gte(p) : big(price).lte(p)))
  const wait = waitingTime(expiration)
  const outcome = samePair || !asset ? '' : !(priceResult.ok && priceNum > 0)
    ? `It costs only the network fee to ${side === 'buy' ? 'ask' : 'list'}.`
    : crosses ? 'Fills in the next block, at this price or better.'
      : wait ? `Waits up to ${wait}, then comes back to you.` : `Waits for a ${side === 'buy' ? 'seller' : 'buyer'}.`

  const exactTotal = totalResult.ok && totalResult.raw > 0 ? fromBase(totalResult.base, quoteDivisible) : ''
  const held = (extra = '') => !address ? null : balanceKnown ? (
    <span className={`${insufficient ? 'text-red-400' : ''} ${extra}`}>Balance {formatAmount(balance)}</span>
  ) : <>Balance {balanceLoading ? 'loading…' : 'unavailable'}</>
  const presets = canPreset ? <BalancePresets onPick={applyBalancePreset} /> : undefined
  /** Settles both sides on what the order will really say. */
  const settle = () => { if (typedTotal !== null && isPositive(amount)) setAmount(amount) }

  /** What the price is judged against: whoever is nearest on the other side, or the last sale. */
  const rivals = (
    <span className="inline-flex gap-3">
      {(side === 'buy' ? bestAsk : bestBid) == null && lastPrice && <button type="button" onClick={() => setPrice(big(lastPrice).toFixed())} className="transition-colors hover:text-zinc-100">Last sold {formatAmount(lastPrice)}</button>}
      {([['Highest buyer', bestBid], ['Cheapest seller', bestAsk]] as const).map(([label, p]) => p != null && !(bestBid != null && bestAsk != null && label !== (side === 'buy' ? 'Cheapest seller' : 'Highest buyer')) && (
        <button key={label} type="button" onClick={() => setPrice(big(p).toFixed())} className="transition-colors hover:text-zinc-100">{label} {formatAmount(p)}</button>
      ))}
    </span>
  )

  const assetTile = (
    <PanelSection>
      <AmountField
        label={side === 'buy' ? 'You get' : 'You sell'}
        value={amount}
        shown={typedTotal === null ? undefined : formatAmount(amountNum)}
        error={typedTotal === null && amount && !amountResult.ok ? rawErrorMessage(amountResult.error, asset) : null}
        onChange={(v) => setAmount(sanitizeAmountInput(v))}
        chip={asset ? <AssetChip asset={asset} label={assetLabel} onClick={() => setPicking(true)} /> : <SelectAssetChip onClick={() => setPicking(true)} />}
        meta={side === 'sell' ? presets : undefined}
        sub={
          <AmountFoot
            right={side === 'sell' && balanceKnown ? <button type="button" onClick={() => setAmount(balanceNormalized)} className="transition-colors hover:text-zinc-100">{held()}</button> : side === 'sell' ? held() : null}
          />
        }
      />
    </PanelSection>
  )
  const moneyTile = (
    <PanelSection>
      <AmountField
        label={side === 'buy' ? 'You pay' : 'You get'}
        value={single ? price : typedTotal ?? exactTotal}
        placeholder={single && marketPrice ? big(marketPrice).toFixed() : '0'}
        shown={!single && typedTotal === null && exactTotal ? formatAmount(exactTotal) : undefined}
        error={single ? price && !priceResult.ok ? rawErrorMessage(priceResult.error, quoteAsset) : null : typedTotal?.trim() && !typedTotalResult.ok ? rawErrorMessage(typedTotalResult.error, quoteAsset) : null}
        onChange={(v) => (single ? setPrice : setTypedTotal)(sanitizeAmountInput(v))}
        onBlur={settle}
        chip={<AssetChip asset={quoteAsset} label={quoteLabel} onClick={onMoney} />}
        meta={side === 'buy' && !single ? presets : undefined}
        sub={
          <AmountFoot
            left={totalUsd ? money(totalUsd) : ''}
            right={typedTotal !== null && exactTotal && !big(exactTotal).isEqualTo(big(typedTotal)) ? <span className="text-zinc-300">Comes to {formatAmount(exactTotal)} {quoteLabel}</span> : side === 'buy' ? held() : null}
          />
        }
      />
    </PanelSection>
  )

  return (
    <>
      <Panel>
        {side === 'buy' ? moneyTile : assetTile}
        <FlipButton onClick={() => onFlip?.()} />
        {side === 'buy' ? assetTile : moneyTile}

        <PriceRow
          value={price}
          onChange={(v) => setPrice(sanitizeAmountInput(v))}
          unit={quoteLabel}
          placeholder={marketPrice ? big(marketPrice).toFixed() : '0'}
          error={price && !priceResult.ok ? rawErrorMessage(priceResult.error, quoteAsset) : null}
          single={single}
          // Each is a step away FROM the market price, so with an empty book there is nothing to offer.
          chips={marketPrice ? (
            <>
              <MiniChip className="max-sm:hidden" onClick={() => applyOffset(10)}>{side === 'buy' ? '−' : '+'}10%</MiniChip>
              <MiniChip onClick={() => applyOffset(0)}>Market</MiniChip>
            </>
          ) : undefined}
          hint={single ? rivals : <AmountFoot left={quoteAsset === 'XCP' && xcpUsd && priceNum > 0 ? money(priceNum * xcpUsd, true) : ''} right={rivals} />}
        />
        <p className={`${single ? 'min-h-[3.125rem]' : 'min-h-6'} px-2 text-sm text-zinc-300`}>{outcome}</p>

        <PanelSection bare className="space-y-2">
          {!validExpiration(expiration) && <FormNotice tone="error">Correct the expiration in Settings before submitting.</FormNotice>}
          {samePair && (
            <FormNotice tone="error">
              {assetLabel} is on both sides of this order. Pick a different asset to price it in.
            </FormNotice>
          )}
          {inputError && inputDetailsUnavailable && (
            <FormNotice tone="error">
              Couldn&apos;t load {inputError.asset}&apos;s details. Check the asset name or try again.
            </FormNotice>
          )}
          {/* An indivisible quote asset has no fractions to round into, so a
              small price × amount lands on zero. Blocking without saying so
              looks like the button is broken. */}
          {totalResult.ok && totalResult.raw === 0 && priceNum > 0 && amountNum > 0 && (
            <FormNotice tone="error">
              This works out to less than one whole {quoteLabel}, which is indivisible. Raise the
              price or the amount.
            </FormNotice>
          )}
          {balanceError && (
            <FormNotice tone="error">
              Couldn&apos;t load your spendable {spendAsset} balance.{' '}
              <button className="underline" onClick={() => void refreshBalance()}>
                Retry
              </button>
              .
            </FormNotice>
          )}
          {txError && <FormNotice tone="error">{txError}</FormNotice>}
          {txStatus === 'confirmed' && txid && <TxBroadcast txid={txid} onReset={reset} />}

          <ConnectCTA
            onClick={submit}
            disabled={!ready}
            tone={!asset || samePair ? 'muted' : side === 'sell' ? 'sell' : 'primary'}
          >
            {busy
              ? COMPOSE_STATUS_LABELS[txStatus] ?? 'Working…'
              : !asset
                ? 'Select a token'
                : samePair
                  ? 'Pick a different pair'
                  : !(priceNum > 0)
                    ? 'Enter a price'
                    : !(amountNum > 0)
                      ? 'Enter an amount'
                      : address && !balanceKnown
                        ? balanceError
                          ? 'Balance unavailable'
                          : 'Checking balance…'
                        : insufficient
                          ? `Not enough ${side === 'buy' ? quoteLabel : assetLabel}`
                          : crosses
                            ? `${side === 'buy' ? 'Buy' : 'Sell'} ${assetLabel}`
                            : `Place ${side} order`}
          </ConnectCTA>
        </PanelSection>
      </Panel>

      <AssetSelect
        open={picking}
        onOpenChange={setPicking}
        onSelect={onAssetChange}
        source={side === 'sell' && address ? 'holdings' : 'pairs'}
      />
    </>
  )
}
