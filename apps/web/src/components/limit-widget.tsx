'use client'

import { useState } from 'react'
import { AssetSelect } from '@/components/asset-select'
import { Panel, PanelSection, AmountField, AssetChip, SelectAssetChip, MiniChip, BalancePresets } from '@/components/ui/form-kit'
import { FormNotice, TxBroadcast } from '@/components/ui/form-notice'
import { ConnectCTA } from '@/components/connect-cta'
import { useWallet } from '@/lib/wallet/wallet-context'
import { useCompose } from '@/lib/wallet/useCompose'
import { useBalance } from '@/lib/hooks/useBalance'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { usePairStats } from '@/lib/hooks/usePairStats'
import { useOrderBook } from '@/lib/hooks/useOrderBook'
import { OrderBookLadder } from '@/components/order-book-ladder'
import { useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { toBase, totalToBase, fromBase, sanitizeAmountInput, rawErrorMessage, big, num, isPositive, DIVISIBLE_DECIMALS, ROUND_DOWN } from '@/utils/numeric'
import { validExpiration } from '@/utils/form-settings'
import { COMPOSE_STATUS_LABELS } from '@/utils/constants'

/**
 * A resting order at a price you pick.
 *
 * Price first, because it is the decision — the presets under it are
 * shortcuts to the prices that already exist (the book's best bid/ask), so
 * setting a limit "just inside the spread" doesn't mean reading the book on
 * another page and copying a number across.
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
  onQuoteChange,
  side,
  expiration,
  compact = false,
  showLadder = false,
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
  onQuoteChange: (asset: string, longname: string | null) => void
  side: 'buy' | 'sell'
  expiration: number
  /**
   * Tighter layout for the rail beside an asset chart. Total stops being a
   * full-size field: it is derived from price × amount and never typed into,
   * so at this width it was a large input competing with the two that are
   * actually editable. As a receipt row it reads the way the swap form's
   * rate and minimum-received lines do.
   */
  compact?: boolean
  /** What the pair's pool would trade one at right now, fee included. Orders fill from it too. */
  poolPrice?: number | null
  /**
   * The resting book beside the form. Off by default: the asset-page rail is
   * already a narrow column beside a chart and has no room for a second one.
   */
  showLadder?: boolean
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
  const [amount, setAmount] = useState(() => sanitizeAmountInput(seedAmount ?? ''))
  /** Which leg the asset picker is choosing for. */
  const [selectorLeg, setSelectorLeg] = useState<'base' | 'quote' | null>(null)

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
  const { bids, asks, spread, spreadPct, isLoading: bookLoading } = useOrderBook(asset ? `${asset}/${quoteAsset}` : '')
  const baseDivisible: boolean | undefined = baseInfo?.divisible
  const quoteDivisible: boolean | undefined =
    quoteAsset === 'XCP' ? true : quoteInfo?.divisible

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
  const spendAmount = side === 'buy' ? total : amountNum

  const amountResult = toBase(amount, baseDivisible)
  const priceResult = toBase(price, true)
  const totalResult = totalToBase(price, amount, quoteDivisible, side === 'sell' ? 'ceil' : 'floor')
  const inputError =
    !amountResult.ok && amount.trim() !== ''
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
    ? `Name the ${side === 'buy' ? 'most you would pay' : 'least you would take'}. It costs only the network fee to ask.`
    : crosses ? 'Fills in the next block at this price or better. Anything left over waits.'
      : `Waits for a ${side === 'buy' ? 'seller' : 'buyer'}${wait ? `, up to ${wait}. Then it comes back to you` : ''}.`

  return (
    <div className="contents">
      <div className="min-w-0">
      <Panel>
        <PanelSection>
          <AmountField
            label="Price each"
            value={price}
            error={price && !priceResult.ok ? rawErrorMessage(priceResult.error, quoteAsset) : null}
            onChange={(v) => setPrice(sanitizeAmountInput(v))}
            placeholder={marketPrice ? big(marketPrice).toFixed() : '0'}
            // A chip, not plain text: this leg is as selectable as the other
            // two, and rendering it as a label made the quote look fixed.
            chip={
              <AssetChip
                asset={quoteAsset}
                label={quoteLabel}
                onClick={() => setSelectorLeg('quote')}
              />
            }
            meta={
              // Every one of these is an offset FROM the market price, so
              // with no asset picked — or a market with an empty book —
              // there is nothing to offset from and they'd be dead buttons.
              marketPrice ? (
                // Ordered furthest-from-market to at-market, so the most
                // aggressive option sits on the right under the thumb —
                // mirroring Max's position in the swap form's presets.
                //
                // Two chips, not four. −1% went first for being inside the
                // spread on most books here; ±5% followed for the same
                // reason in weaker form — these books are thin enough that
                // 5% and 10% rarely name different sides of anything, so it
                // was a third button asking for a distinction the market
                // could not make. What is left is "at market" and "clearly
                // away from it", which are the two real intentions.
                <div className="flex items-center gap-1">
                  <MiniChip onClick={() => applyOffset(10)}>
                    {side === 'buy' ? '−' : '+'}10%
                  </MiniChip>
                  <MiniChip onClick={() => applyOffset(0)}>Market</MiniChip>
                </div>
              ) : undefined
            }
            sub={
              <div className="flex items-center justify-between gap-2">
                <span className="flex gap-3">
                  {bestBid != null && <span>Highest buyer {formatAmount(bestBid)}</span>}
                  {bestAsk != null && <span>Cheapest seller {formatAmount(bestAsk)}</span>}
                </span>
                {/* Buying spends the QUOTE, and the quote chip is on this
                    field — the swap form puts a balance under the field whose
                    asset it belongs to, not wherever there is room. */}
                {address && side === 'buy' && (
                  <span className="text-zinc-500">
                    Available: {balanceKnown ? formatAmount(balance) : balanceLoading ? 'loading…' : 'unavailable'}
                  </span>
                )}
              </div>
            }
          />
        </PanelSection>

        <PanelSection>
          <AmountField
            label="Amount"
            value={amount}
            error={amount && !amountResult.ok ? rawErrorMessage(amountResult.error, asset) : null}
            onChange={(v) => setAmount(sanitizeAmountInput(v))}
            chip={
              asset ? (
                <AssetChip asset={asset} label={assetLabel} onClick={() => setSelectorLeg('base')} />
              ) : (
                <SelectAssetChip onClick={() => setSelectorLeg('base')} />
              )
            }
            meta={canPreset ? <BalancePresets onPick={applyBalancePreset} /> : undefined}
            sub={
              // Every field in the swap form carries a sub row — fiat on the
              // left, something contextual on the right — and that rhythm is
              // what makes the sections equal height. Without one, this field
              // rendered visibly shorter than the rest of the card.
              <div className="flex items-center justify-between gap-2">
                <span>{totalUsd ? money(totalUsd) : ''}</span>
                {address && spendAsset && side === 'sell' && balanceKnown ? (
                  <button
                    onClick={() => setAmount(balanceNormalized)}
                    className="transition-colors hover:text-zinc-300"
                  >
                    Available: {formatAmount(balance)}
                  </button>
                ) : address && spendAsset && side === 'sell' ? (
                  <span>Available: {balanceLoading ? 'loading…' : 'unavailable'}</span>
                ) : null}
              </div>
            }
          />
        </PanelSection>

        {compact ? (
          <PanelSection>
            {/* The swap form's price line: one row, primary reading on the
                left and its secondary on the right, no labels stacked above
                values. Fixed height so it doesn't jump when the fiat value
                appears. */}
            <div className="flex h-6 items-center justify-between gap-2">
              <span className="text-zinc-400">
                Total <span className="font-medium text-zinc-50">{total > 0 ? formatAmount(total) : '0'} {quoteLabel}</span>
              </span>
              <span className="text-zinc-300">
                {totalUsd ? money(totalUsd) : ''}
              </span>
            </div>
            <p className="mt-1 min-h-10 text-pretty text-sm text-zinc-400">{outcome}</p>
          </PanelSection>
        ) : (
          <PanelSection>
            <AmountField
              label="Total"
              value={total > 0 ? formatAmount(total) : ''}
              readOnly
              chip={<AssetChip asset={quoteAsset} label={quoteLabel} />}
              sub={totalUsd ? money(totalUsd) : undefined}
              meta={
                address && side === 'buy' ? (
                  <span className="text-xs text-zinc-500">
                    Available: {balanceKnown ? formatAmount(balance) : balanceLoading ? 'loading…' : 'unavailable'}
                  </span>
                ) : undefined
              }
            />
          </PanelSection>
        )}

        <PanelSection bare className="space-y-2">
          {!validExpiration(expiration) && <FormNotice tone="error">Correct the expiration in Settings before submitting.</FormNotice>}
          {amountResult.ok && totalResult.ok && <p className="break-words px-1 text-sm text-zinc-300">
            {side === 'buy' ? 'Spend at most' : 'Receive at least'} {fromBase(totalResult.base, quoteDivisible)} {quoteLabel} for {fromBase(amountResult.base, baseDivisible)} {assetLabel}.
          </p>}
          {samePair && (
            <FormNotice tone="error">
              {assetLabel} is on both sides of this order. Pick a different asset to price it in.
            </FormNotice>
          )}
          {inputError && (
            <FormNotice tone="error">
              {inputDetailsUnavailable
                ? `Couldn't load ${inputError.asset}'s details. Check the asset name or try again.`
                : rawErrorMessage(inputError.error, inputError.asset)}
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
          {insufficient && spendAmount > 0 && (
            <FormNotice tone="error">
              Not enough {spendAsset} — you have {formatAmount(balance)}.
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
                  : address && !balanceKnown
                    ? balanceError
                      ? 'Balance unavailable'
                      : 'Checking balance…'
                  : `${side === 'buy' ? 'Buy' : 'Sell'} ${assetLabel}`}
          </ConnectCTA>
        </PanelSection>
      </Panel>

      <AssetSelect
        open={selectorLeg !== null}
        onOpenChange={(o) => setSelectorLeg(o ? selectorLeg : null)}
        onSelect={(a, longname) =>
          selectorLeg === 'quote' ? onQuoteChange(a, longname) : onAssetChange(a, longname)
        }
      />
      </div>

      {/* Only where there is room for it: the asset-page rail is already a
          narrow column beside a chart, and /limit drops it when its own chart
          is open, exactly as /buy and /sell drop the dispenser ladder. */}
      {showLadder && !samePair && (
        <OrderBookLadder
          bids={bids ?? []}
          asks={asks ?? []}
          spread={spread ?? '0'}
          spreadPct={spreadPct ?? '0'}
          isLoading={bookLoading}
          quoteLabel={quoteLabel}
          onPickPrice={(p) => setPrice(p.replace(/\.?0+$/, ''))}
        />
      )}
    </div>
  )
}
