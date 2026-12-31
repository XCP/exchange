'use client'

import { useState } from 'react'
import Link from 'next/link'
import { tradeHref } from '@/lib/trade-link'
import { AssetSelect } from '@/components/asset-select'
import { Panel, PanelSection, AmountField, AmountFoot, AssetChip, BalancePresets, FlipButton, MiniChip, PriceLine, DetailRow, PriceRow } from '@/components/ui/form-kit'
import { FormNotice, TxBroadcast } from '@/components/ui/form-notice'
import { ConnectCTA } from '@/components/connect-cta'
import { useWallet } from '@/lib/wallet/wallet-context'
import { useBalance } from '@/lib/hooks/useBalance'
import { useCompose } from '@/lib/wallet/useCompose'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAddressDispensers } from '@/lib/hooks/useAssetDispensers'
import { useMempoolDispenses } from '@/lib/hooks/useMempool'
import { useBtcBalance } from '@/lib/hooks/useBtcBalance'
import { useBtcPrice, useFeeRate } from '@/lib/hooks/useNetworkInfo'
import { useSatsMode } from '@/lib/sats-context'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { formatBtcAmount } from '@/utils/format-price'
import { lotsLeft, mostForSats } from '@/lib/dispenser-route'
import { toBase, fromBase, sanitizeAmountInput, rawErrorMessage, big, num, fromSats, isPositive, ROUND_DOWN } from '@/utils/numeric'
import { validFeeRate } from '@/utils/form-settings'
import { COMPOSE_STATUS_LABELS } from '@/utils/constants'
import type { Dispenser } from '@/types/trading'

/** Left unspent so the miner fee has somewhere to come from. */
const FEE_HEADROOM_SATS = 2000

/** Exact, as a string — this divides prices, so a float literal won't do. */
const SATS_PER_BTC = '100000000'

/** How many tokens a dispenser can actually hand over, in whole lots. */
const capacityTokens = (d: Dispenser) => big(d.give_quantity_normalized).times(lotsLeft(d))

/** A dispenser payment: an input or two, the payment, a marker and change. */
const DISPENSE_VBYTES = 250

/**
 * Buying from a dispenser.
 *
 * You type how many tokens you want, or how much bitcoin to spend; the other
 * side and the dispenser it comes from are both derived. Which dispenser is not
 * a choice the buyer has to make: a payment can only ever reach one, so the
 * form takes the cheapest that holds the whole amount.
 */
export function DispenseWidget({
  asset,
  assetLabel,
  onAssetChange,
  dispensers,
  dispensersLoading,
  pinnedAddress,
  onMoney,
  onFlip,
  mode,
  feeRate,
  lotOnly,
  seedAmount,
  onNamePrice,
}: {
  asset: string
  /** The route's canonical name — a subasset's longname where it has one. */
  assetLabel: string
  onAssetChange?: (asset: string, longname: string | null) => void
  /** Price-sorted, cheapest first. */
  dispensers: Dispenser[]
  dispensersLoading: boolean
  /** Opens the choice of what to pay with, or be paid in. */
  onMoney?: () => void
  /** Turns the trade round. */
  onFlip?: () => void
  /** From ?address= — a link into one specific dispenser overrides routing. */
  pinnedAddress: string | null
  mode: 'buy' | 'sell'
  /** 0 means the network median at compose time. */
  feeRate: number
  /** True when this asset has no single-unit dispensers to offer. */
  lotOnly?: boolean
  /** Tokens to open with. A starting value: the form owns it from there. */
  seedAmount?: string
  /** Moves on to naming a price, where the form has that to offer. */
  onNamePrice?: () => void
}) {
  const { formatAmount, money, displayText } = useDisplayPreferences()
  const { address } = useWallet()
  const { status: txStatus, txid, error: txError, composeDispense, composeDispenser, reset } = useCompose()
  const { satsMode } = useSatsMode()
  const btcPrice = useBtcPrice()
  // A dispenser only sells whole lots, so an amount wanted that falls between
  // two is pointed out, and an amount to spend buys as many as it covers.
  const [wanted, setWanted] = useState(seedAmount ?? '')
  /** Bitcoin to spend, when that is the side that was typed. Null while the amount wanted is. */
  const [spend, setSpend] = useState<string | null>(null)
  const [selectorOpen, setSelectorOpen] = useState(false)

  const {
    info: assetInfo,
    error: assetInfoError,
    notFound: assetInfoNotFound,
  } = useAssetInfo(asset || null)
  // Existing dispensers already carry verbose asset info, so buying can stay
  // usable through a transient metadata outage. Creating the first dispenser
  // has no such fallback and waits for the asset endpoint, never for a market.
  const divisible = assetInfo?.divisible ?? dispensers[0]?.asset_info?.divisible

  /**
   * Routing: cheapest dispenser that can fill the whole order.
   *
   * A dispense pays one address, so splitting across dispensers would mean
   * several transactions and several wallet prompts. Rather than build that,
   * the form picks a single dispenser and the amount snaps to what it holds.
   * With nothing typed the cheapest one is shown, which is also what someone
   * buying a single unit will get.
   */
  /** Dispensers somebody is already buying from, unconfirmed. */
  const contested = useMempoolDispenses()
  const pinnedIndex = pinnedAddress ? dispensers.findIndex((d) => d.source === pinnedAddress) : -1
  const spendResult = toBase(spend ?? '', !satsMode)
  const spending = spend !== null && spendResult.ok && spendResult.base !== '0'
  const forSpend = !spending ? null : pinnedIndex >= 0
    ? (() => { const one = mostForSats([dispensers[pinnedIndex]], spendResult.base); return one && { index: pinnedIndex, lots: one.lots } })()
    : mostForSats(dispensers, spendResult.base, contested)
  const tokensInput = spend === null ? wanted : forSpend ? big(dispensers[forSpend.index].give_quantity_normalized).times(forSpend.lots).toFixed() : ''
  /** Types an amount wanted, which takes over from any amount to spend. */
  const setTokensInput = (v: string) => { setWanted(v); setSpend(null) }
  const requested = big(tokensInput)
  const requestedResult = toBase(tokensInput, divisible)
  const typed = requestedResult.ok && requestedResult.base !== '0'
  const routedIndex = (() => {
    if (dispensers.length === 0) return -1
    if (pinnedIndex >= 0) return pinnedIndex
    if (forSpend) return forSpend.index
    // Nothing typed, nothing routed. Highlighting the cheapest row before the
    // buyer has said what they want reads as a choice already made on their
    // behalf, and the quote underneath it is for an amount they never entered.
    if (!typed) return -1
    const fits = dispensers.findIndex(
      (d) => capacityTokens(d).isGreaterThanOrEqualTo(requested) && !contested.has(d.tx_hash),
    )
    if (fits >= 0) return fits
    // Everything deep enough is contested — take the cheapest that fits
    // anyway and warn, rather than silently routing to a dearer one.
    const anyFits = dispensers.findIndex((d) => capacityTokens(d).isGreaterThanOrEqualTo(requested))
    if (anyFits >= 0) return anyFits
    // More than any one dispenser holds: route to the deepest so the order
    // fills as far as a single payment can, and let the amount snap down.
    let best = 0
    for (let i = 1; i < dispensers.length; i++) {
      if (capacityTokens(dispensers[i]).isGreaterThan(capacityTokens(dispensers[best]))) best = i
    }
    return best
  })()
  const selected = routedIndex >= 0 ? dispensers[routedIndex] : undefined

  const maxDispenses = selected ? lotsLeft(selected) : 0

  // FEE_HEADROOM_SATS is held back because the miner fee comes out of the same
  // coins: a "max" that spent the entire balance would compose and then fail
  // for want of a fee.
  const { sats: btcSats, isLoading: btcLoading, error: btcError } = useBtcBalance(address)
  const spendable = Math.max(0, btcSats - FEE_HEADROOM_SATS)
  const btcKnown = !btcLoading && !btcError
  const affordableLots = selected && btcSats > 0 ? num(big(spendable).dividedBy(big(selected.satoshirate)).integerValue(ROUND_DOWN)) : 0
  // Without a connected wallet the dispenser's stock is the only known limit.
  const maxLots = address ? Math.min(maxDispenses, affordableLots) : maxDispenses

  const perLot = selected ? big(selected.give_quantity_normalized) : big(0)
  // Whole lots only, and never more than the dispenser still holds.
  const n =
    selected && perLot.isGreaterThan(0) && requested.isFinite()
      ? Math.min(Math.max(0, maxLots), num(requested.dividedBy(perLot).integerValue(ROUND_DOWN)))
      : 0
  const tokens = num(perLot.times(n))

  /**
   * WHY the amount was cut, not just that it was.
   *
   * `n` is clamped by three different things at once — whole lots, the
   * dispenser's stock, and what your bitcoin covers — and all three used to
   * surface as the same grey line reading "Rounds down to N". Asking for
   * 1,000,000 with enough BTC for 204 therefore reported a rounding, which is
   * what you call losing a fraction of a lot, not 99.98% of your order.
   *
   * Stock and balance are the ones worth interrupting for: they mean "you
   * cannot have what you asked for", where lot rounding only ever costs less
   * than a single lot and belongs in the quiet sub-line it already had.
   */
  const wantedLots =
    selected && perLot.isGreaterThan(0) && requested.isFinite() && requested.isGreaterThan(0)
      ? num(requested.dividedBy(perLot).integerValue(ROUND_DOWN))
      : 0
  const shortOfStock = wantedLots > maxDispenses
  // Only meaningful with a wallet connected; without one the balance is unknown.
  const shortOfBalance = !!address && wantedLots > affordableLots && affordableLots <= maxDispenses
  /** Whole-lot remainder only — the typed amount was affordable and in stock. */
  const rounded =
    requested.isFinite() &&
    requested.isGreaterThan(0) &&
    tokens < num(requested) &&
    !shortOfStock &&
    !shortOfBalance
  // `satoshirate` is the field core's payout formula reads
  // (messages/dispense.py: must_give = floor(btc_amount / satoshirate)).
  // satoshi_price is a convenience mirror and is NOT what consensus uses.
  const satsOwed = selected ? big(selected.satoshirate).times(n) : big(0)

  /**
   * An oracle dispenser prices in fiat and settles at the rate when the
   * payment confirms, so no fixed token amount can be promised here.
   */
  const oraclePriced = !!selected?.oracle_address

  /**
   * Which OTHER dispensers at this address the same payment also triggers.
   *
   * Not all of them. Core computes `must_give = floor(btc_amount /
   * satoshirate)` per dispenser (messages/dispense.py) and a result of zero
   * pays nothing — so a dispenser priced ABOVE what is being sent is simply
   * skipped. Sending 0.02 to an address running 0.01 / 0.02 / 0.03 triggers
   * the first two and leaves the third alone.
   *
   * The corollary is the part worth showing: that same floor means the 0.01
   * dispenser pays TWICE, because 0.02 buys two of its lots. The bonus is
   * not one of each, it is however many each price divides into.
   *
   * Capped by stock, since core skips a dispenser that cannot cover what the
   * payment asks of it rather than paying it partially.
   */
  const { dispensers: atAddress } = useAddressDispensers(selected?.source ?? null)
  const alsoPays = atAddress
    .filter((d) => d.tx_hash !== selected?.tx_hash)
    .map((d) => {
      const rate = big(d.satoshirate)
      if (!rate.isGreaterThan(0)) return null
      const lots = satsOwed.dividedBy(rate).integerValue(ROUND_DOWN)
      const stockLots = big(d.give_remaining).dividedBy(big(d.give_quantity)).integerValue(ROUND_DOWN)
      const paid = lots.isLessThan(stockLots) ? lots : stockLots
      if (!paid.isGreaterThan(0)) return null
      return { asset: d.asset, amount: paid.times(big(d.give_quantity_normalized)) }
    })
    .filter((x): x is { asset: string; amount: ReturnType<typeof big> } => x !== null)


  /** What the whole amount asked for costs, whether or not this wallet covers it. */
  const asked = selected ? big(selected.satoshirate).times(Math.min(wantedLots, maxDispenses)) : big(0)
  /**
   * How much dearer this seller is than the cheapest. One payment reaches one
   * dispenser, so a big order can go straight past a cheap small one to
   * something far more expensive, and that has to be said.
   */
  const cheapest = dispensers.find((d) => lotsLeft(d) > 0 && !contested.has(d.tx_hash))
  const over = selected && cheapest && isPositive(cheapest.price_normalized) ? num(big(selected.price_normalized).dividedBy(big(cheapest.price_normalized)).minus(1).times(100)) : 0
  const inField = (sats: string) => satsMode ? sats : fromBase(sats, true)
  const each = selected ?? dispensers[0]
  const eachBtc = each?.price_normalized && isPositive(each.price_normalized) ? each.price_normalized : null
  const medianFeeRate = useFeeRate()
  const effectiveFeeRate = feeRate || medianFeeRate
  const feeUsd = effectiveFeeRate != null && btcPrice ? ((effectiveFeeRate * DISPENSE_VBYTES) / 1e8) * btcPrice : null
  /** What one payment can buy: from the seller it would go to, or the cheapest before an amount says otherwise. */
  const available = each ? capacityTokens(each).toFixed() : ''

  const busy = txStatus === 'composing' || txStatus === 'signing' || txStatus === 'broadcasting'
  const ready = typed && !!selected && n > 0 && Number.isSafeInteger(n) && !busy && !oraclePriced &&
    validFeeRate(feeRate) && !shortOfStock && !shortOfBalance && !rounded

  const submit = () => {
    if (!ready || !selected) return
    composeDispense({
      dispenser: selected.source,
      quantity: satsOwed.toFixed(0),
      fee_rate: feeRate || undefined,
    })
  }

  if (mode === 'sell') {
    return (
      <CreateDispenser
        asset={asset}
        assetLabel={assetLabel}
        divisible={divisible}
        detailsUnavailable={!!assetInfoError || assetInfoNotFound}
        onAssetChange={onAssetChange}
        dispensers={dispensers}
        onMoney={onMoney}
        onFlip={onFlip}
        compose={composeDispenser}
        feeRate={feeRate}
        txStatus={txStatus}
        txid={txid}
        txError={txError}
        reset={reset}
      />
    )
  }

  /** Settles both sides on what will really be bought and paid. */
  const settle = () => { if (forSpend) setTokensInput(tokensInput) }
  const shown = big(spend === null ? asked.toFixed(0) : satsOwed.toFixed(0))
  const shownUsd = btcPrice && shown.isGreaterThan(0) ? fromSats(shown.toFixed(0)) * btcPrice : null

  return (
    <>
        <Panel>
          <PanelSection>
            <AmountField
              label="You pay"
              value={spend ?? (asked.isGreaterThan(0) ? satsMode ? asked.toFixed(0) : asked.shiftedBy(-8).toFixed(8) : '')}
              onChange={(v) => setSpend(sanitizeAmountInput(v))}
              onBlur={settle}
              error={spend?.trim() && !spendResult.ok ? rawErrorMessage(spendResult.error, 'BTC') : null}
              chip={<AssetChip asset="BTC" onClick={onMoney} />}
              meta={address && spendable > 0 && dispensers.length > 0 ? (
                <BalancePresets onPick={(pct) => {
                  const sats = big(spendable).times(pct).dividedBy(100).integerValue(ROUND_DOWN).toFixed(0)
                  const most = mostForSats(pinnedIndex >= 0 ? [dispensers[pinnedIndex]] : dispensers, sats, contested)
                  const from = most && (pinnedIndex >= 0 ? dispensers[pinnedIndex] : dispensers[most.index])
                  if (most && from) setTokensInput(big(from.give_quantity_normalized).times(most.lots).toFixed())
                  else setSpend(inField(sats))
                }} />
              ) : undefined}
              sub={
                <AmountFoot
                  left={shownUsd != null ? money(shownUsd) : ''}
                  right={spending && forSpend && !satsOwed.isEqualTo(spendResult.ok ? spendResult.base : 0) && satsOwed.isGreaterThan(0)
                    ? <span className="text-zinc-300">Uses {inField(satsOwed.toFixed(0))} {satsMode ? 'sats' : 'BTC'}</span>
                    : address ? <span className={shortOfBalance ? 'text-red-400' : undefined}>Balance {btcKnown ? displayText(formatBtcAmount(fromSats(btcSats), satsMode, false)) : btcLoading ? 'loading…' : 'unavailable'}</span> : null}
                />
              }
            />
          </PanelSection>

          <FlipButton onClick={() => onFlip?.()} />

          <PanelSection>
            <AmountField
              label="You get"
              value={tokensInput}
              error={spend === null && tokensInput && !requestedResult.ok ? rawErrorMessage(requestedResult.error, asset) : null}
              onChange={(v) => setTokensInput(sanitizeAmountInput(v))}
              chip={
                <AssetChip
                  asset={asset}
                  label={assetLabel}
                  onClick={onAssetChange ? () => setSelectorOpen(true) : undefined}
                />
              }
              sub={
                <AmountFoot
                  left={lotOnly && each ? `Sold ${formatAmount(each.give_quantity_normalized)} at a time` : ''}
                  right={dispensers.length > 0 ? (
                    <button type="button" onClick={() => setTokensInput(available)} title="Dispensers pay out one at a time, so this is the most one payment can buy" className="transition-colors hover:text-zinc-100">
                      {formatAmount(available)} available
                    </button>
                  ) : ''}
                />
              }
            />
          </PanelSection>

          {(eachBtc || dispensersLoading) && (
            <PriceLine
              details={selected && wantedLots > 0 ? (
                <>
                  <DetailRow label="Bought from">{pinnedIndex >= 0 ? 'The dispenser you picked' : routedIndex === 0 ? 'The cheapest dispenser' : 'The cheapest dispenser with enough'}</DetailRow>
                  {effectiveFeeRate != null && (
                    <DetailRow label="Bitcoin network fee">
                      {feeUsd != null ? <>{money(feeUsd)} <span className="text-zinc-400">at {effectiveFeeRate} sat/vB</span></> : `${effectiveFeeRate} sat/vB`}
                    </DetailRow>
                  )}
                  <DetailRow label="Arrives">By itself, once your bitcoin confirms</DetailRow>
                </>
              ) : undefined}
            >
              {eachBtc && <>1 {assetLabel} = {displayText(big(eachBtc).toFixed(8))} BTC{btcPrice && <span className="text-zinc-400"> ({money(num(eachBtc) * btcPrice, true)})</span>}</>}
            </PriceLine>
          )}

          <PanelSection bare className="space-y-2">
            {!validFeeRate(feeRate) && <FormNotice tone="error">Correct the fee rate in Settings before submitting.</FormNotice>}
            {(shortOfStock || (shortOfBalance && btcKnown && n > 0) || rounded) && (
              <FormNotice tone="warn">
                {shortOfBalance
                  ? `Your bitcoin covers ${formatAmount(tokens)} ${assetLabel}.`
                  : shortOfStock ? `The most one dispenser holds is ${formatAmount(perLot.times(maxDispenses).toFixed())} ${assetLabel}.`
                    : `This is sold ${formatAmount(selected?.give_quantity_normalized)} at a time.`}
                {n > 0 && <>{' '}<button type="button" onClick={() => setTokensInput(perLot.times(n).toFixed())} className="font-medium underline underline-offset-4">Buy {formatAmount(tokens)} instead</button></>}
              </FormNotice>
            )}
            {cheapest && pinnedIndex < 0 && over >= 10 && !shortOfBalance && !shortOfStock && (
              <FormNotice tone="warn">
                {over >= 100 ? `${formatAmount(Math.round(over / 10 + 10) / 10)} times the cheapest price.` : `${over.toFixed(0)}% above the cheapest price.`} That seller has only {formatAmount(capacityTokens(cheapest).toFixed())}, and one payment reaches one seller.{' '}
                <button type="button" onClick={() => setTokensInput(capacityTokens(cheapest).toFixed())} className="font-medium underline underline-offset-4">Buy {formatAmount(capacityTokens(cheapest).toFixed())} instead</button>
              </FormNotice>
            )}
            {spending && !forSpend && dispensers.length > 0 && (
              <FormNotice tone="info">
                That is less than the smallest amount on sale.
              </FormNotice>
            )}
            {/* Keyed on the LIST, not on the routed pick. Nothing is routed
                until an amount is typed, and "no open dispensers" beside a
                full list of them is the worst kind of wrong. */}
            {dispensers.length === 0 && !dispensersLoading && (
              <FormNotice tone="info">
                No dispenser is selling {assetLabel} right now.{onNamePrice && asset !== 'XCP' && <>{' '}<button type="button" onClick={onNamePrice} className="font-medium text-zinc-50 underline underline-offset-4">Offer your own price</button> in XCP instead.</>}
              </FormNotice>
            )}
            {selected && contested.has(selected.tx_hash) && (
              <FormNotice tone="warn">
                Someone is already buying from this dispenser and their payment has not confirmed
                yet. A dispenser pays in transaction order, so if it empties first your BTC is
                spent and nothing is sent back. Wait a block, or pick another price.
              </FormNotice>
            )}
            {oraclePriced && (
              <FormNotice tone="error">
                This dispenser is priced by an oracle and settles at the rate when your payment
                confirms, so the amount you receive can&apos;t be fixed here. Pick another dispenser.
              </FormNotice>
            )}
            {alsoPays.length > 0 && (
              <FormNotice tone="warn">
                This payment also triggers {alsoPays.length} other dispenser
                {alsoPays.length === 1 ? '' : 's'} at the same address, so you will additionally
                receive{' '}
                {alsoPays
                  .map((d) => `${formatAmount(d.amount.toFixed())} ${d.asset}`)
                  .join(', ')}
                . Dispensers priced above what you send are not triggered.
              </FormNotice>
            )}
            {txError && <FormNotice tone="error">{txError}</FormNotice>}
            {txStatus === 'confirmed' && txid && <TxBroadcast txid={txid} onReset={reset} />}

            <ConnectCTA onClick={submit} disabled={!ready}>
              {busy
                ? COMPOSE_STATUS_LABELS[txStatus] ?? 'Working…'
                : dispensers.length === 0 && !dispensersLoading
                  ? 'None for sale'
                  : !typed && !(spending && !forSpend)
                    ? 'Enter an amount'
                    : address && !btcKnown
                      ? btcLoading ? 'Checking balance…' : 'Balance unavailable'
                      : shortOfBalance
                        ? 'Not enough BTC'
                        : `Buy ${assetLabel}`}
            </ConnectCTA>
            <p className="px-1 text-center text-sm text-zinc-500">
              Purchases are final. Yours arrives once the bitcoin confirms.
            </p>
          </PanelSection>
        </Panel>

        {onAssetChange && (
          <AssetSelect
            open={selectorOpen}
            onOpenChange={setSelectorOpen}
            onSelect={(next, longname) => {
              setTokensInput('')
              onAssetChange(next, longname)
            }}
          />
        )}
    </>
  )
}

/**
 * Selling side: open a dispenser of your own.
 *
 * Counterparty lets a dispenser vend any lot size per payment. This form only
 * opens ONE-token dispensers, and that is a deliberate narrowing rather than
 * an omission.
 *
 * Measured against every open dispenser on mainnet (26,123): 94.5% already
 * vend exactly one token. The lot field was a required question with the same
 * answer nineteen times in twenty, sitting above the two fields that carry
 * the actual decision.
 *
 * The reason it can be dropped rather than merely defaulted is that a lot
 * size is not the only way to price something cheap, and it is the worse way.
 * The obvious objection is Bitcoin's dust limit — a token worth 90 satoshis
 * cannot be bought one at a time, since the payment output would be
 * unrelayable — so surely those sellers need a bigger lot? They do not. A
 * sub-dust RATE is legal and works: the buyer pays a multiple and core hands
 * back floor(paid / rate). Checked against the chain: 2,914 dispensers carry
 * a rate below dust (down to 1 satoshi) and 76.8% of them have dispensed —
 * a HIGHER hit rate than the above-dust ones.
 *
 * And it is better for the buyer. At 100 sat/token they must spend 546 sats
 * but may take 6, 7, 8 — any number. At a lot of 100 they must take exactly
 * 100, 200, 300. Pinning the lot to one gives finer granularity, not coarser.
 *
 * What is genuinely lost is bundling — the 4.2% who chose a lot above one
 * with a price that did not require it, selling a deliberate 10-pack. That is
 * a merchandising choice this form no longer expresses, and those sellers
 * need a venue that does.
 */
/** Every dispenser this form opens vends exactly this much per payment. */
const LOT = '1'
/**
 * Standard dust for a P2PKH output. Below this a payment cannot relay, so it
 * is the floor on a SINGLE purchase — not on the price. See above.
 */
const DUST_SATS = 546
function CreateDispenser({
  asset,
  assetLabel,
  divisible,
  detailsUnavailable,
  feeRate,
  onAssetChange,
  dispensers,
  onMoney,
  onFlip,
  compose,
  txStatus,
  txid,
  txError,
  reset,
}: {
  asset: string
  assetLabel: string
  divisible: boolean | undefined
  detailsUnavailable: boolean
  onAssetChange?: (asset: string, longname: string | null) => void
  dispensers: Dispenser[]
  onMoney?: () => void
  onFlip?: () => void
  compose: ReturnType<typeof useCompose>['composeDispenser']
  feeRate: number
  txStatus: string
  txid: string | null
  txError: string | null
  reset: () => void
}) {
  const { formatAmount, money } = useDisplayPreferences()
  const { address } = useWallet()
  const btcPrice = useBtcPrice()
  const [price, setPrice] = useState('')
  /** Null until it is touched, when things that come whole start at one. */
  const [draftEscrow, setEscrow] = useState<string | null>(null)
  const escrow = draftEscrow ?? (divisible === false ? '1' : '')
  /** One of a thing that comes whole: its price is the whole trade, so it is asked for once. */
  const single = divisible === false && escrow.trim() === '1'
  const [selectorOpen, setSelectorOpen] = useState(false)
  const {
    balance,
    balanceNormalized,
    balanceError,
    balanceLoading,
    refreshBalance,
  } = useBalance(address, asset)
  const balanceKnown = balance !== null && balanceNormalized !== null

  const priceNum = num(price)
  const escrowNum = num(escrow)
  const usdPerToken = btcPrice ? priceNum * btcPrice : null

  // The asset's legs use its own scale; the BTC leg is always satoshis,
  // whatever the asset is. That mix is the whole div/indiv trap here.
  const lotResult = toBase(LOT, divisible)
  const escrowResult = toBase(escrow, divisible)
  // One token per dispense, so the rate IS the price — no multiplication, and
  // nothing for a rounding step to land between.
  const rateResult = toBase(price, true)
  const inputError = !escrowResult.ok && escrow.trim() !== '' ? escrowResult.error : null

  const rateSats = rateResult.ok ? Number(rateResult.base) : 0
  /**
   * The smallest purchase a buyer can actually make. Under the dust limit a
   * single token is not a relayable payment, so they must take enough at once
   * to clear it — which is a fact about the listing worth stating up front
   * rather than leaving a buyer to discover.
   */
  const minPurchase = rateSats > 0 && rateSats < DUST_SATS ? Math.ceil(DUST_SATS / rateSats) : 1

  /**
   * A dispenser vends whole tokens, so a fractional escrow strands its
   * remainder — locked up but never dispensable. Recoverable by closing the
   * dispenser, so this warns rather than blocks.
   */
  const strandedRemainder =
    divisible === true && escrowNum > 0 ? num(big(escrow).modulo(big(LOT))) : 0
  const dispenses = escrowNum > 0 ? num(big(escrow).dividedBy(big(LOT)).integerValue(ROUND_DOWN)) : 0
  /**
   * Escrowing less than one whole token is not a remainder problem, it is a
   * dispenser that can never dispense — every token in it is stranded from
   * the moment it opens. Only reachable on a divisible asset, and it blocks
   * rather than warns because there is no outcome worth paying a fee for.
   */
  const escrowBelowOneLot = escrowNum > 0 && dispenses === 0

  /**
   * Undercut the cheapest open dispenser by the smallest amount there is.
   *
   * Dispensers aren't a queue — a buyer pays whichever address they like — so
   * being cheapest doesn't win a position, it just makes yours the one most
   * buyers take. That makes the useful move "one satoshi under the floor"
   * rather than any particular discount, and one satoshi is the least you can
   * give up to get it.
   *
   * Computed in satoshis rather than by subtracting 0.00000001 from a decimal,
   * because a non-unit-lot dispenser can price a token at a FRACTION of a
   * satoshi (a 546-sat lot of 100 is 5.46 sat/token). Flooring that already
   * lands strictly below it; only an exact integer needs the extra step down.
   */
  const cheapestSats = (() => {
    const ask = dispensers[0]?.price_normalized
    if (!ask) return null
    const sats = big(ask).times(SATS_PER_BTC)
    return sats.isFinite() && sats.isGreaterThan(0) ? sats : null
  })()
  const floorSats = (() => {
    if (!cheapestSats) return null
    const down = cheapestSats.integerValue(ROUND_DOWN)
    const under = down.isLessThan(cheapestSats) ? down : down.minus(1)
    // At one satoshi there is nothing left to undercut with.
    return under.isGreaterThanOrEqualTo(1) ? under : null
  })()
  /** Above the floor by a margin, for listing without racing to the bottom. */
  const aboveFloorSats = cheapestSats
    ? cheapestSats.times(110).dividedBy(100).integerValue(ROUND_DOWN)
    : null
  const setSats = (sats: ReturnType<typeof big> | null) => {
    if (!sats) return
    setPrice(sats.dividedBy(SATS_PER_BTC).toFixed(8).replace(/0+$/, '').replace(/\.$/, ''))
  }

  /** How the price compares with what is already on sale. */
  const standing = !cheapestSats ? '' : !(priceNum > 0) ? `Cheapest on sale ${cheapestSats.dividedBy(SATS_PER_BTC).toFixed(8)}`
    : big(price).times(SATS_PER_BTC).isLessThan(cheapestSats) ? 'Cheapest on sale' : big(price).times(SATS_PER_BTC).isEqualTo(cheapestSats) ? 'Same as the cheapest' : 'Cheaper ones sell first'

  const busy = txStatus === 'composing' || txStatus === 'signing' || txStatus === 'broadcasting'
  const overBalance = balanceKnown && big(escrow).isGreaterThan(big(balanceNormalized))
  const ready =
    validFeeRate(feeRate) &&
    lotResult.ok &&
    escrowResult.ok &&
    escrowResult.raw > 0 &&
    rateResult.ok &&
    rateSats > 0 &&
    priceNum > 0 &&
    balanceKnown &&
    !overBalance &&
    !escrowBelowOneLot &&
    !busy

  const submit = () => {
    if (!ready || !lotResult.ok || !escrowResult.ok || !rateResult.ok) return
    compose({
      asset,
      give_quantity: lotResult.base,
      escrow_quantity: escrowResult.base,
      mainchainrate: rateResult.base,
      fee_rate: feeRate || undefined,
    })
  }

  return (
    <>
        <Panel>
          <PanelSection>
            <AmountField
              label="You sell"
              value={escrow}
              onChange={(v) => setEscrow(sanitizeAmountInput(v))}
              error={escrow && !escrowResult.ok ? rawErrorMessage(escrowResult.error, asset) : null}
              chip={
                <AssetChip
                  asset={asset}
                  label={assetLabel}
                  onClick={onAssetChange ? () => setSelectorOpen(true) : undefined}
                />
              }
              meta={address && divisible !== undefined && isPositive(balanceNormalized) ? (
                <BalancePresets onPick={(pct) => {
                  // Whole ones only: a dispenser hands over one at a time.
                  setEscrow(big(balanceNormalized).times(pct).dividedBy(100).integerValue(ROUND_DOWN).toFixed(0))
                }} />
              ) : undefined}
              sub={
                <AmountFoot
                  right={address ? balanceKnown ? (
                    <button type="button" onClick={() => setEscrow(balanceNormalized)} className={`transition-colors hover:text-zinc-100 ${overBalance ? 'text-red-400' : ''}`}>
                      Balance {formatAmount(balance)}
                    </button>
                  ) : `Balance ${balanceLoading ? 'loading…' : 'unavailable'}` : ''}
                />
              }
            />
          </PanelSection>

          <FlipButton onClick={() => onFlip?.()} />

          <PanelSection>
            <AmountField
              label="You get"
              value={single ? price : rateSats > 0 && dispenses > 0 ? big(rateSats).times(dispenses).dividedBy(SATS_PER_BTC).toFixed(8) : ''}
              onChange={(v) => setPrice(sanitizeAmountInput(v))}
              readOnly={!single}
              error={single && price && !rateResult.ok ? rawErrorMessage(rateResult.error, 'BTC') : null}
              placeholder={single && cheapestSats ? cheapestSats.dividedBy(SATS_PER_BTC).toFixed(8) : '0'}
              chip={<AssetChip asset="BTC" onClick={onMoney} />}
              sub={<AmountFoot left={dispenses > 0 && usdPerToken ? money(usdPerToken * dispenses) : ''} right={dispenses > 1 ? 'If they all sell' : ''} />}
            />
          </PanelSection>

          <PriceRow
            value={price}
            onChange={(v) => setPrice(sanitizeAmountInput(v))}
            unit="BTC"
            placeholder={cheapestSats ? cheapestSats.dividedBy(SATS_PER_BTC).toFixed(8) : '0'}
            error={price && !rateResult.ok ? rawErrorMessage(rateResult.error, 'BTC') : null}
            single={single}
            // Sit above the cheapest, or go just under it. With nothing on sale there is nothing to step from.
            chips={cheapestSats ? (
              <>
                <MiniChip className="max-sm:hidden" onClick={() => setSats(aboveFloorSats)}>+10%</MiniChip>
                {floorSats && <MiniChip onClick={() => setSats(floorSats)}>Floor</MiniChip>}
              </>
            ) : undefined}
            hint={single ? standing : <AmountFoot left={usdPerToken ? money(usdPerToken, true) : ''} right={standing} />}
          />

          <PanelSection bare className="space-y-2">
            {inputError === 'unknown-divisibility' && detailsUnavailable && (
              <FormNotice tone="error">
                Couldn&apos;t load {asset}&apos;s details. Check the asset name or try again.
              </FormNotice>
            )}
            {balanceError && (
              <FormNotice tone="error">
                Couldn&apos;t load your spendable {assetLabel} balance.{' '}
                <button className="underline" onClick={() => void refreshBalance()}>
                  Retry
                </button>
                .
              </FormNotice>
            )}
            {/* Both of these are consequences of the price, not mistakes in
                it — the dispenser works either way — so they warn. */}
            {minPurchase > 1 && !overBalance && (
              <FormNotice tone="warn">
                At this price buyers have to take at least {minPurchase} {assetLabel} at once, because
                Bitcoin does not carry smaller payments. Raise the price, or <Link href={tradeHref(assetLabel, { side: 'sell', way: 'limit' })} className="underline">sell for XCP</Link> instead.
              </FormNotice>
            )}
            {escrowBelowOneLot && !overBalance && (
              <FormNotice tone="error">
                Sell at least 1 {assetLabel}. A dispenser hands over one at a time.
              </FormNotice>
            )}
            {strandedRemainder > 0 && !escrowBelowOneLot && !overBalance && (
              <FormNotice tone="warn">
                Dispensers hand over whole ones, so {formatAmount(strandedRemainder)} {assetLabel} cannot
                sell. It comes back when you close the dispenser.
              </FormNotice>
            )}
            {txError && <FormNotice tone="error">{txError}</FormNotice>}
            {txStatus === 'confirmed' && txid && <TxBroadcast txid={txid} onReset={reset} />}

            <ConnectCTA onClick={submit} disabled={!ready} tone="sell">
              {busy
                ? COMPOSE_STATUS_LABELS[txStatus] ?? 'Working…'
                : priceNum <= 0
                  ? 'Enter a price'
                  : escrowNum <= 0
                    ? 'Enter an amount'
                    : address && !balanceKnown
                      ? balanceError
                        ? 'Balance unavailable'
                        : 'Checking balance…'
                      : overBalance
                        ? `Not enough ${assetLabel}`
                        : 'Open dispenser'}
            </ConnectCTA>
            <p className="px-1 text-center text-sm text-zinc-500">
              Close the dispenser any time to get the rest back.
            </p>
          </PanelSection>
        </Panel>

        {onAssetChange && (
          <AssetSelect
            open={selectorOpen}
            onOpenChange={setSelectorOpen}
            onSelect={(next, longname) => {
              setPrice('')
              onAssetChange(next, longname)
            }}
            // Not `dispensers`: opening a dispenser CREATES the market, so
            // restricting the picker to assets that already have one would
            // rule out the entire reason for being on this form. Browses
            // your own balances — you can only escrow what you hold — and
            // searches every asset that exists.
            source="holdings"
          />
        )}
    </>
  )
}
