'use client'

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { useBalance } from '@/lib/hooks/useBalance'
import { useCompose } from '@/lib/wallet/useCompose'
import { useConnectFlow } from '@/lib/wallet/useConnectFlow'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import {
  usePoolDepositQuote,
  usePoolWithdrawQuote,
  type PoolAddressPosition,
  type PoolSummary,
} from '@/lib/hooks/usePools'
import { Panel, PanelSection, AmountField, AssetChip, SelectAssetChip, MiniChip, CTA } from '@/components/ui/form-kit'
import { Tabs, SegmentedList, SegmentedTrigger } from '@/components/ui/tabs'
import { FormNotice } from '@/components/ui/form-notice'
import { Receipts } from '@/components/receipt'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { poolFeeLabel } from '@/utils/pool-fee'
import { useXcpPrice } from '@/lib/hooks/useNetworkInfo'
import { toBase, fromBase, slippageMinimum, sanitizeAmountInput, rawErrorMessage, fieldError, big, num, ROUND_DOWN } from '@/utils/numeric'
import { COMPOSE_STATUS_LABELS } from '@/utils/constants'
import { parseRawInteger } from '@xcp/wallet-sdk/amounts'
import { validFeeRate, validSlippage } from '@/utils/form-settings'
import { wholeDeposit } from '@/lib/whole-deposit'

/**
 * Add and remove liquidity for one pool.
 *
 * Shares the grammar of every other form on the site — one card, hairline
 * sections, a big numeral per leg with its asset on the right, and a receipt
 * of derived figures underneath. It previously used a denser table-like
 * layout of its own, which made the same action look like a different product
 * depending on which page you reached it from.
 *
 * The "swap" third tab is gone. It rendered "pool swap composition is not
 * available in this view yet" above a permanently disabled button, and the
 * swap it described now exists as a real mode beside this one on /swap.
 */

/** Shares of an LP position, matching the amount presets on the trade forms. */
const WITHDRAW_PRESETS = [25, 50, 75, 100] as const

/** The two things you can do to a pool you are in. */
export type PoolManageTab = 'deposit' | 'withdraw'

/**
 * Exact conversions for the pool forms. A pool freely mixes an indivisible
 * asset with a divisible one, so each leg carries its own flag; the LP token
 * itself is always divisible.
 */
function fromRawAmount(value: number | string | null | undefined, divisible: boolean | undefined) {
  if (value == null) return ''
  return fromBase(value, divisible)
}

/** Round DOWN — a minimum-received that rounds up is a promise the pool can break. */
function applySlippage(raw: number | string | null | undefined, slippagePercent: number) {
  if (raw == null) return '0'
  return slippageMinimum(raw, slippagePercent)
}

export function PoolManagePanel(props: ComponentProps<typeof ManagePanel>) {
  return <Receipts><ManagePanel {...props} /></Receipts>
}

function ManagePanel({
  pool,
  position,
  walletStatus,
  address,
  slippagePercent,
  feeRate = 0,
  tab: controlledTab,
  onTabChange,
  legA,
  legB,
  onSelectAsset,
  settings,
}: {
  /**
   * Null while the pair is still being chosen, or when the chosen pair has no
   * pool. The form still renders in that state — with `onSelectAsset` its own
   * legs ARE the pair picker, so there is nothing to show before it except
   * the form itself.
   */
  pool: PoolSummary | null
  position: PoolAddressPosition | null
  walletStatus: 'not_detected' | 'disconnected' | 'connected'
  address: string | null
  /**
   * Lifted to the page so it can live behind the gear beside the mode tabs,
   * which is rendered above this component. It is a setting like the fee
   * rate, not an input like an amount.
   */
  slippagePercent: number
  feeRate?: number
  /**
   * Optional, and only /liquidity passes it: there the tab IS the URL
   * (/liquidity/deposit vs /liquidity/withdrawal), so it has to be readable
   * and writable from outside. Everywhere else the choice is local to the
   * card and stays here — a page that does not care should not have to hold
   * state it never reads.
   */
  tab?: PoolManageTab
  onTabChange?: (tab: PoolManageTab) => void
  /**
   * The legs, when the caller owns them. Only /liquidity does: on /swap and
   * /pool the pair is already settled by the page, and a resolved pool
   * overrides these anyway so the quantities always match the order the
   * quote and compose endpoints use.
   */
  legA?: string
  legB?: string | null
  /** Stands beside the Deposit and Withdraw switch. */
  settings?: ReactNode
  /** Makes the leg chips clickable. Without it they are labels, as before. */
  onSelectAsset?: (which: 'a' | 'b') => void
}) {
  const { formatAmount, money } = useDisplayPreferences()
  const wallet = useConnectFlow()
  const [ownTab, setOwnTab] = useState<PoolManageTab>('deposit')
  const askedTab = controlledTab ?? ownTab
  const setTab = onTabChange ?? setOwnTab
  const [depositA, setDepositA] = useState('')
  const [depositB, setDepositB] = useState('')
  /** The second amount while it is being typed; what goes in is always what the pool's ratio makes of the first. */
  const [typedB, setTypedB] = useState<string | null>(null)
  /**
   * Withdrawals are a SHARE, not a typed LP quantity.
   *
   * Nobody holds an opinion denominated in LP tokens — they want out of a
   * quarter, or all of it. Every venue surveyed agrees: PancakeSwap's remove
   * form opens on a percentage with 25/50/75/Max, and only offers a typed LP
   * amount behind a "Detailed" toggle. Launchpad does the same. We were the
   * outlier, asking for the abstraction instead of the intent.
   */
  const [withdrawPct, setWithdrawPct] = useState(100)
  /**
   * The legs are shown in the order they were PICKED, not the pool's.
   *
   * Counterparty stores a pool's assets in a fixed order and every endpoint
   * answers in it, so the two orders disagree half the time — pick XCP then
   * PEPECASH and the pool is PEPECASH/XCP. Rendering the pool's order made a
   * form that rearranged itself under the user; rendering the picked order
   * without care would swap the legs of a signed transaction.
   *
   * Neither is necessary. The quote endpoints accept either order and answer
   * with the assets NAMED, so the mapping is by name and this file never has
   * to know what the canonical order is or how it is derived.
   */
  const assetA = legA ?? pool?.asset_a ?? ''
  const assetB = legB ?? pool?.asset_b ?? null

  /**
   * Withdraw is unreachable until a pool is.
   *
   * The pair is chosen ON the deposit side, one leg at a time, because that
   * is what a deposit is — two assets. A withdrawal is about a POOL, and
   * asking for it with a one-asset picker labelled "Select pair" was asking
   * the wrong question with the wrong control: picking XCP does not name a
   * pool, it names half of one.
   *
   * So the tab is disabled until the pair resolves, and landing on
   * /liquidity/withdrawal cold shows the deposit side rather than an empty
   * form. Deep links that carry a pair — every link /positions emits — open
   * on withdraw directly, because those already name a pool.
   */
  const tab: PoolManageTab = pool ? askedTab : 'deposit'
  const {
    info: assetAInfo,
    error: assetAInfoError,
    notFound: assetAInfoNotFound,
  } = useAssetInfo(assetA || null)
  const {
    info: assetBInfo,
    error: assetBInfoError,
    notFound: assetBInfoNotFound,
  } = useAssetInfo(assetB)
  const {
    balance: balanceA,
    balanceNormalized: balanceANormalized,
    balanceError: balanceAError,
    balanceLoading: balanceALoading,
    refreshBalance: refreshBalanceA,
  } = useBalance(address, assetA || null)
  const {
    balance: balanceB,
    balanceNormalized: balanceBNormalized,
    balanceError: balanceBError,
    balanceLoading: balanceBLoading,
    refreshBalance: refreshBalanceB,
  } = useBalance(address, assetB)
  const { status, error, composePoolDeposit, composePoolWithdraw, reset, describe } = useCompose()
  const { xcpUsd } = useXcpPrice()

  // Not defaulted: an unresolved asset blocks the action rather than being
  // assumed divisible, which would be a 1e8 error on an indivisible one.
  const assetADivisible: boolean | undefined = assetAInfo?.divisible
  const assetBDivisible: boolean | undefined = assetBInfo?.divisible
  const detailsUnavailableAsset =
    assetA && (!!assetAInfoError || assetAInfoNotFound)
      ? assetA
      : assetB && (!!assetBInfoError || assetBInfoNotFound)
        ? assetB
        : null
  const validationA = toBase(depositA, assetADivisible)
  const reserves = pool && (pool.asset_a === assetA ? [pool.reserve_a_raw, pool.reserve_b_raw] : [pool.reserve_b_raw, pool.reserve_a_raw]).map((r) => parseRawInteger(r ?? 0))
  /** Beside a token that only comes whole, not every amount can be matched. Undefined where any can. */
  const fit = validationA.ok && validationA.raw > 0 && assetBDivisible === false && reserves && reserves[0] > 0n && reserves[1] > 0n
    ? wholeDeposit(BigInt(validationA.base), reserves[0], reserves[1]) : undefined
  const depositAResult = !validationA.ok || fit === null ? null : fit ? { base: fit.give.toString(), raw: Number(fit.give) } : validationA
  /** What the least deposit takes: enough for one of them. */
  const leastA = fit === null && reserves ? fromBase(((reserves[0] + reserves[1] - 1n) / reserves[1]).toString(), assetADivisible) : null
  const depositARaw = depositAResult?.raw ?? 0
  const { quote: depositQuote, isLoading: depositQuoteLoading, isValidating: depositValidating, error: depositQuoteError, refreshQuote: refreshDepositQuote } = usePoolDepositQuote(
    assetA || null,
    assetB,
    depositAResult?.base ?? null,
  )
  const lpBalanceRaw = position?.balance.balance_raw ?? 0
  const lpBalanceBase = (() => {
    try { return parseRawInteger(lpBalanceRaw).toString() } catch { return null }
  })()
  /**
   * Exact: an LP balance is a base-unit integer that can exceed 2^53, and
   * flooring is what keeps "Max" from asking for one unit more than is held.
   */
  const withdrawBase = big(lpBalanceBase ?? '0')
    .times(withdrawPct)
    .dividedBy(100)
    .integerValue(ROUND_DOWN)
    .toFixed(0)
  const withdrawRaw = num(withdrawBase)
  const { quote: withdrawQuote, isLoading: withdrawQuoteLoading, isValidating: withdrawValidating, error: withdrawQuoteError, refreshQuote: refreshWithdrawQuote } = usePoolWithdrawQuote(
    assetA || null,
    assetB,
    withdrawBase,
  )
  const minLpQuantity = applySlippage(depositQuote?.quantity_minted_estimate, slippagePercent)

  /**
   * Both quote endpoints echo `asset_a`/`asset_b` in the pool's own order,
   * whichever order they were asked in. Matching on the name is what lets the
   * display order float free of it — and it fails safe: an unrecognised pair
   * yields undefined rather than the wrong leg's number.
   */
  const quoteFlipped = depositQuote != null && depositQuote.asset_a !== assetA
  const requiredForB = quoteFlipped
    ? depositQuote?.quantity_a_required
    : depositQuote?.quantity_b_required

  const withdrawFlipped = withdrawQuote?.asset_a != null && withdrawQuote.asset_a !== assetA
  const withdrawEstA = withdrawFlipped
    ? withdrawQuote?.quantity_b_estimate
    : withdrawQuote?.quantity_a_estimate
  const withdrawEstB = withdrawFlipped
    ? withdrawQuote?.quantity_a_estimate
    : withdrawQuote?.quantity_b_estimate
  const minQuantityA = applySlippage(withdrawEstA, slippagePercent)
  const minQuantityB = applySlippage(withdrawEstB, slippagePercent)
  const isBusy = status === 'composing' || status === 'signing' || status === 'broadcasting'

  const quotedB = requiredForB != null ? fromRawAmount(requiredForB, assetBDivisible) : ''
  const hasLpPosition = lpBalanceRaw > 0

  /**
   * The paired leg is DERIVED, not asked for.
   *
   * Consensus clamps every deposit to the pool's current ratio, so a typed
   * second amount is either the same number the quote already knows or one
   * the chain will reject. It used to be an empty field with a "Use pool
   * ratio" chip beside it — a button to fill in the only valid answer. Every
   * venue surveyed fills it as you type; Uniswap greys it to say it is
   * computed, which `dim` does here.
   *
   * The exception is the first deposit: with no reserves there is no ratio,
   * and that deposit is what SETS the price, so both legs are typed.
   */
  const isFirstDeposit = depositQuote?.first_deposit === true
  const depositBValue = isFirstDeposit ? depositB : fit ? fit.other.toString() : fit === null ? '' : quotedB
  const validationB = toBase(depositBValue, assetBDivisible)
  const ratio = reserves && reserves[0] > 0n && reserves[1] > 0n ? reserves : null
  const typedBResult = typedB == null ? null : toBase(typedB, assetBDivisible)
  /** Starting from the second side: the first is whatever it takes. */
  const typeB = (text: string) => {
    if (!ratio) return setDepositB(text)
    setTypedB(text)
    const b = toBase(text, assetBDivisible)
    setDepositA(b.ok && b.raw > 0 ? fromBase(((BigInt(b.base) * ratio[0] + ratio[1] - 1n) / ratio[1]).toString(), assetADivisible) : '')
  }
  const depositBResult = validationB.ok ? validationB : null
  const depositBRaw = depositBResult?.raw ?? 0

  /**
   * USD, but only through XCP.
   *
   * There is no price feed for an arbitrary Counterparty asset, so a
   * PEPECASH/BITCRYSTALS pool simply has no dollar value to show and says
   * nothing rather than inventing one. Where a leg IS XCP the whole deposit
   * can be priced: a ratio-matched deposit puts equal value in both legs by
   * construction, so one side's dollar figure is the other's too.
   *
   * The first deposit is the exception — it SETS the ratio, so the legs are
   * only equal if the depositor makes them equal, and just the XCP leg is
   * priced.
   */
  const xcpSide = assetA === 'XCP' ? 'a' : assetB === 'XCP' ? 'b' : null
  const xcpLegAmount = xcpSide === 'a' ? num(depositA) : xcpSide === 'b' ? num(depositBValue) : 0
  const legUsd = xcpUsd && xcpSide && xcpLegAmount > 0 ? xcpLegAmount * xcpUsd : null
  const usdText = (forSide: 'a' | 'b') => {
    if (legUsd == null) return ''
    if (isFirstDeposit && xcpSide !== forSide) return ''
    return money(legUsd)
  }

  /**
   * Canonical order comes from the QUOTE, not from the pool.
   *
   * Both cases need it and only one of them has a pool: a first deposit into
   * a pair nobody has opened still gets `asset_a`/`asset_b` back from the
   * quote endpoint, in the order consensus will store them. Reading it here
   * is what lets this form create a pool as well as add to one — which it
   * has to, now that there is no separate create page. The first deposit IS
   * the creation.
   */
  const canonicalA = depositQuote?.asset_a ?? pool?.asset_a ?? null
  const balanceAReady = balanceA !== null && balanceANormalized !== null
  const balanceBReady = balanceB !== null && balanceBNormalized !== null
  const depositAOverBalance = balanceAReady && big(depositA).isGreaterThan(big(balanceANormalized))
  const depositBOverBalance = balanceBReady && big(depositBValue).isGreaterThan(big(balanceBNormalized))
  /** As much of the first as both balances can match. */
  const mostA = (() => {
    if (!ratio || balanceANormalized === null || balanceBNormalized === null) return null
    const [a, b] = [toBase(balanceANormalized, assetADivisible), toBase(balanceBNormalized, assetBDivisible)]
    if (!a.ok || !b.ok) return null
    const matched = (BigInt(b.base) * ratio[0]) / ratio[1]
    const most = matched < BigInt(a.base) ? matched : BigInt(a.base)
    return most > 0n ? fromBase(most.toString(), assetADivisible) : null
  })()
  const sharePart = ratio && depositARaw > 0 ? depositARaw / Number(ratio[0]) : null
  const owned = position?.ownership ?? 0
  const shareAfter = sharePart == null ? null : (owned + sharePart) / (1 + sharePart)
  const [preparing, setPreparing] = useState(false)
  const [quoteChanged, setQuoteChanged] = useState(false)
  const intentVersion = useRef(0)
  useEffect(() => { intentVersion.current++ }, [depositA, depositBValue, withdrawBase, assetA, assetB, assetADivisible, assetBDivisible, address, slippagePercent, feeRate])
  const validSettings = validSlippage(slippagePercent) && validFeeRate(feeRate)
  const depositPairMatches = !!depositQuote &&
    ((depositQuote.asset_a === assetA && depositQuote.asset_b === assetB) ||
     (depositQuote.asset_a === assetB && depositQuote.asset_b === assetA))
  const withdrawPairMatches = !!withdrawQuote &&
    ((withdrawQuote.asset_a === assetA && withdrawQuote.asset_b === assetB) ||
     (withdrawQuote.asset_a === assetB && withdrawQuote.asset_b === assetA))
  const depositValid =
    validSettings && !preparing && !depositQuoteLoading && !depositValidating && !depositQuoteError && depositPairMatches &&
    (isFirstDeposit || minLpQuantity !== '0') &&
    !!canonicalA &&
    !!depositAResult &&
    !!depositBResult &&
    depositARaw > 0 &&
    depositBRaw > 0 &&
    balanceAReady &&
    balanceBReady &&
    !depositAOverBalance &&
    !depositBOverBalance
  const withdrawValid = validSettings && !preparing && !withdrawQuoteLoading && !withdrawValidating && !withdrawQuoteError && withdrawPairMatches &&
    !!pool && position?.address === address && position?.pool.lp_asset === pool.lp_asset &&
    withdrawRaw > 0 && big(withdrawBase).isLessThanOrEqualTo(big(lpBalanceRaw)) &&
    minQuantityA !== '0' && minQuantityB !== '0'

  const submitDeposit = async () => {
    if (!depositValid || !canonicalA || !assetB) return
    const version = intentVersion.current
    setPreparing(true)
    try {
      const fresh = await refreshDepositQuote()
      if (version !== intentVersion.current) return
      if (!fresh || JSON.stringify(fresh) !== JSON.stringify(depositQuote)) { setQuoteChanged(true); return }
    } catch { setQuoteChanged(true); return } finally { setPreparing(false) }
    setQuoteChanged(false)
    /**
     * Composed in CONSENSUS order regardless of what is on screen. This is
     * the one place the two orders must be reconciled, and it is reconciled
     * by name: whichever leg the protocol calls asset_a gets that leg's
     * amount.
     */
    const displayIsCanonical = canonicalA === assetA
    describe({ kind: 'deposit', through: 'pool', asset: assetA === 'XCP' ? assetB : assetA, label: `${assetA} / ${assetB}`, amount: null, money: null })
    composePoolDeposit({
      asset_a: displayIsCanonical ? assetA : assetB,
      asset_b: displayIsCanonical ? assetB : assetA,
      // Exact digit strings — a base-unit quantity can exceed 2^53.
      quantity_a: displayIsCanonical ? depositAResult!.base : depositBResult!.base,
      quantity_b: displayIsCanonical ? depositBResult!.base : depositAResult!.base,
      min_lp_quantity: minLpQuantity,
      fee_rate: feeRate || undefined,
    })
  }

  const submitWithdraw = async () => {
    if (!withdrawValid || !pool) return
    const version = intentVersion.current
    setPreparing(true)
    try {
      const fresh = await refreshWithdrawQuote()
      if (version !== intentVersion.current) return
      if (!fresh || JSON.stringify(fresh) !== JSON.stringify(withdrawQuote)) { setQuoteChanged(true); return }
    } catch { setQuoteChanged(true); return } finally { setPreparing(false) }
    setQuoteChanged(false)
    // Same reconciliation as the deposit: the minimums are per-asset, and the
    // protocol names them by the pool's order rather than the screen's.
    const displayIsPoolOrder = pool.asset_a === assetA
    describe({ kind: 'withdraw', through: 'pool', asset: assetA === 'XCP' ? pool.asset_b === 'XCP' ? pool.asset_a : pool.asset_b : assetA, label: `${pool.asset_a} / ${pool.asset_b}`, amount: null, money: null })
    composePoolWithdraw({
      lp_asset: pool.lp_asset,
      quantity: withdrawBase,
      min_quantity_a: displayIsPoolOrder ? minQuantityA : minQuantityB,
      min_quantity_b: displayIsPoolOrder ? minQuantityB : minQuantityA,
      fee_rate: feeRate || undefined,
    })
  }

  const cta = (label: string, disabled: boolean, empty = false) => {
    /**
     * The button says what is missing before it says what it does. An unpicked
     * leg and a pair with no pool are different problems, and "Deposit
     * liquidity" greyed out names neither of them.
     */
    if (!assetB) {
      return (
        <CTA disabled tone="muted">
          Select a token
        </CTA>
      )
    }
    // A missing pool only blocks WITHDRAW. On the deposit side it is the
    // thing about to be created, so the button says so and stays live.
    if (!pool && tab === 'withdraw') {
      return (
        <CTA disabled tone="muted">
          No {assetA} / {assetB} pool
        </CTA>
      )
    }
    if (walletStatus !== 'connected') {
      // Via the shared flow, so a visitor with no extension gets the install
      // modal rather than a button that sets an error nobody renders.
      return (
        <>
          {wallet.connectError && <FormNotice tone="error">{wallet.connectError}</FormNotice>}
          <CTA tone="plain" onClick={wallet.start} disabled={wallet.connecting}>
            {wallet.connecting ? 'Connecting…' : 'Connect wallet'}
          </CTA>
          {wallet.walletModal}
        </>
      )
    }
    return (
      <CTA
        onClick={
          status === 'confirmed' || status === 'error'
            ? reset
            : tab === 'withdraw'
              ? submitWithdraw
              : submitDeposit
        }
        disabled={isBusy || disabled}
      >
        {status === 'confirmed'
          ? 'New action'
          : status === 'error'
            ? 'Try again'
            : isBusy
              ? (COMPOSE_STATUS_LABELS[status] ?? 'Working…')
              : empty ? 'Enter an amount' : label}
      </CTA>
    )
  }

  /** Fiat left, balance right — the sub-row rhythm every other form uses. */
  const balanceLine = (
    balance: number | null,
    onMax: (() => void) | null,
    usd = '',
    asset: string | null = '',
    loading = false,
  ) => (
    <div className="flex items-center justify-between gap-2">
      <span>{usd}</span>
      {/* No asset, no balance. "Balance: 0" on an unpicked leg reads as a
          fact about your wallet rather than about the empty slot. */}
      {asset !== null && address && balance === null ? (
        <span>Balance: {loading ? 'loading…' : 'unavailable'}</span>
      ) : asset !== null && address && balance !== null ? (
        onMax ? (
          <button onClick={onMax} className="transition-colors hover:text-zinc-100">
            Balance: {formatAmount(balance)}
          </button>
        ) : (
          <span>Balance: {formatAmount(balance)}</span>
        )
      ) : null}
    </div>
  )

  return (
    <>
      <Panel>
        {/*
          Deposit and Withdraw are two directions of ONE form, not two forms,
          so the switch lives inside the card rather than floating above it —
          the same relationship Buy/Sell has on the limit form. Full width and
          split evenly because there are exactly two and neither is secondary.

          It sat outside the card sharing a row with loose slippage chips,
          which read as page furniture and made the card start mid-thought.
          Slippage went behind the gear where the other settings already are.
        */}
        <div className="mb-3 flex items-center gap-1">
          <Tabs
            className="min-w-0 flex-1"
            value={tab}
            onValueChange={(v) => {
              setTab(v as 'deposit' | 'withdraw')
              reset()
            }}
          >
            <SegmentedList className="w-full" tone="inPanel">
              <SegmentedTrigger value="deposit">deposit</SegmentedTrigger>
              <SegmentedTrigger
                value="withdraw"
                disabled={!pool}
                title={pool ? undefined : 'Pick both sides of a pair first'}
              >
                withdraw
              </SegmentedTrigger>
            </SegmentedList>
          </Tabs>
          {settings}
        </div>

        {tab === 'deposit' ? (
          <>
            <PanelSection>
              <AmountField
                label="You put in"
                value={depositA}
                onChange={(v) => { setTypedB(null); setDepositA(sanitizeAmountInput(v)) }}
                onBlur={() => { if (fit) setDepositA(fromBase(fit.give.toString(), assetADivisible)) }}
                error={depositA && !validationA.ok ? rawErrorMessage(validationA.error, assetA) : null}
                chip={<AssetChip asset={assetA} onClick={onSelectAsset && (() => onSelectAsset('a'))} />}
                sub={balanceLine(
                  balanceA,
                  balanceANormalized === null ? null : () => { setTypedB(null); setDepositA(balanceANormalized) },
                  usdText('a'),
                  '',
                  balanceALoading,
                )}
              />
            </PanelSection>

            <PanelSection>
              <AmountField
                // The ratio qualifier is only true once a pool exists to
                // have one. Before that it describes a rule nothing is
                // enforcing yet.
                label={pool && !isFirstDeposit ? 'And the same worth of' : 'And'}
                value={typedB ?? (ratio ? depositBValue : depositB)}
                // The ratio leaves a speck over, worth nothing and hard to read past.
                shown={ratio && depositBValue ? big(depositBValue).decimalPlaces(Math.max(0, 8 - depositBValue.split('.')[0].length)).toFixed() : undefined}
                error={typedB ? (typedBResult && !typedBResult.ok ? fieldError(typedBResult.error, assetB ?? 'asset') : null) : depositBValue && !validationB.ok ? rawErrorMessage(validationB.error, assetB ?? 'asset') : null}
                onChange={(v) => typeB(sanitizeAmountInput(v))}
                onBlur={() => setTypedB(null)}
                readOnly={!assetB}
                // Greyed while a fresh quote is in flight: the old number is
                // still readable as a reference but is visibly not the answer.
                dim={typedB == null && !isFirstDeposit && depositQuoteLoading}
                chip={
                  assetB ? (
                    <AssetChip asset={assetB} onClick={onSelectAsset && (() => onSelectAsset('b'))} />
                  ) : (
                    // The unpicked leg, styled like the swap form's: an empty
                    // slot reads as an invitation, a disabled chip as a fault.
                    <SelectAssetChip onClick={() => onSelectAsset?.('b')} />
                  )
                }
                sub={
                  balanceLine(balanceB, balanceBNormalized === null ? null : () => { typeB(balanceBNormalized); if (ratio) setTypedB(null) }, usdText('b'), assetB, balanceBLoading)
                }
              />
            </PanelSection>

            {(depositQuote || depositQuoteLoading) && (
              <PanelSection className="space-y-1.5 text-sm">
                {depositQuoteLoading ? (
                  <PoolRow label="Pool ratio">fetching…</PoolRow>
                ) : depositQuote?.first_deposit ? (
                  <PoolRow label="Opening price">Set by the two amounts</PoolRow>
                ) : (
                  <>
                    {/* "Pairs with" lived here when the second leg was an
                        empty field. It now fills itself, so the row was the
                        same number printed twice. */}
                    {shareAfter != null && <PoolRow label="Your share of the pool">{owned > 0 && <span className="text-zinc-400">{percent(owned)} → </span>}{percent(shareAfter)}</PoolRow>}
                    {pool?.implied_fee_apy_30d != null && <PoolRow label="Pays a year, going by 30 days">{percent(pool.implied_fee_apy_30d)}</PoolRow>}
                    <PoolRow label="Max slippage">{slippagePercent}%</PoolRow>
                    {/* What the pool charges swappers, which is what an LP
                        earns. Shown instead of an APR: with this few pool
                        matches a yield figure would be noise dressed as a
                        rate, while the fee is a fact about the pool. */}
                    <PoolRow label="Traders pay">{poolFeeLabel(assetA, assetB ?? '')}</PoolRow>
                  </>
                )}
              </PanelSection>
            )}

            <PanelSection bare className="space-y-2">
              {leastA && <FormNotice tone="warn" action={{ label: `Add ${formatAmount(leastA)}`, onClick: () => setDepositA(leastA) }}>Too little for 1 {assetB}</FormNotice>}
              {!validSettings && <FormNotice tone="error">Check settings</FormNotice>}
              {quoteChanged && <FormNotice tone="warn">Amounts changed, check again</FormNotice>}
              {detailsUnavailableAsset && (
                <FormNotice tone="error">{detailsUnavailableAsset} didn’t load</FormNotice>
              )}
              {(balanceAError || balanceBError) && (
                <FormNotice tone="error" action={{ label: 'Retry', onClick: () => void (balanceAError ? refreshBalanceA() : refreshBalanceB()) }}>Balance didn’t load</FormNotice>
              )}
              {(depositAOverBalance || depositBOverBalance) && (
                <FormNotice tone="error" action={mostA !== null && { label: 'Use the most', onClick: () => { setTypedB(null); setDepositA(mostA) } }}>
                  Not enough {depositAOverBalance ? assetA : assetB}
                </FormNotice>
              )}
              {status === 'error' && error && <FormNotice tone="error">{error}</FormNotice>}
              {cta(pool ? 'Deposit liquidity' : 'Create pool & deposit', !depositValid, !depositA && !depositB)}
            </PanelSection>
          </>
        ) : (
          <>
            <PanelSection>
              <AmountField
                label="Share to take out"
                value={`${withdrawPct}%`}
                readOnly
                // Reachable only with a pool, so the LP token always exists.
                chip={null}
                meta={
                  hasLpPosition ? (
                    <div className="flex items-center gap-1">
                      {WITHDRAW_PRESETS.map((p) => (
                        <MiniChip
                          key={p}
                          active={withdrawPct === p}
                          onClick={() => setWithdrawPct(p)}
                        >
                          {p === 100 ? 'Max' : `${p}%`}
                        </MiniChip>
                      ))}
                    </div>
                  ) : undefined
                }
                sub={
                  <div className="flex items-center justify-between gap-2">
                    {/* The LP figure still shows — it is what gets signed —
                        but as a consequence of the share, not the question. */}
                    <span>{withdrawRaw > 0 ? `${fromRawAmount(withdrawBase, true)} pool tokens` : ''}</span>
                    {hasLpPosition && <span>You own {percent(owned)} of the pool</span>}
                  </div>
                }
              />
            </PanelSection>

            {(withdrawQuote || withdrawQuoteLoading) && (
              <PanelSection className="min-h-44 space-y-1.5 text-sm">
                {withdrawQuoteLoading ? (
                  <PoolRow label="Underlying">fetching…</PoolRow>
                ) : withdrawQuote?.pool_exists && withdrawQuote.quantity_a_estimate != null ? (
                  <>
                    <p className="text-base text-zinc-400">You get</p>
                    {([[assetA, withdrawEstA, assetADivisible], [assetB ?? '', withdrawEstB, assetBDivisible]] as const).map(([asset, raw, divisible]) => {
                      const amount = fromRawAmount(raw, divisible)
                      return (
                        <div key={asset} className="flex items-center justify-between gap-3 py-1">
                          <span className="min-w-0 truncate text-2xl font-medium tracking-[-0.02em] tabular-nums text-zinc-100">{formatAmount(amount || 0)}{asset === 'XCP' && xcpUsd && amount ? <span className="ml-2 text-sm font-normal tracking-normal text-zinc-400">{money(num(amount) * xcpUsd)}</span> : null}</span>
                          <AssetChip asset={asset} />
                        </div>
                      )
                    })}
                    <PoolRow label={`At least, with ${slippagePercent}% slippage`}>
                      {fromRawAmount(minQuantityA, assetADivisible) || '—'} {assetA} +{' '}
                      {fromRawAmount(minQuantityB, assetBDivisible) || '—'} {assetB}
                    </PoolRow>
                  </>
                ) : (
                  <PoolRow label="Underlying">{withdrawQuote?.message ?? 'enter an amount'}</PoolRow>
                )}
              </PanelSection>
            )}

            <PanelSection bare className="space-y-2">
              {!validSettings && <FormNotice tone="error">Check settings</FormNotice>}
              {quoteChanged && <FormNotice tone="warn">Amounts changed, check again</FormNotice>}
              {address && !hasLpPosition && (
                <FormNotice tone="info">None of this pool is yours</FormNotice>
              )}
              {status === 'error' && error && <FormNotice tone="error">{error}</FormNotice>}
              {cta('Withdraw liquidity', !withdrawValid)}
            </PanelSection>
          </>
        )}
      </Panel>
    </>
  )
}

/** A share of a pool, which can be very small. */
const percent = (part: number) => (part > 0 && part < 0.0001 ? 'Under 0.01%' : `${(part * 100).toFixed(2)}%`)

/** A receipt line, matching the swap form's rows. */
function PoolRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-zinc-400">{label}</span>
      <span className="text-right tabular-nums text-zinc-100">{children}</span>
    </div>
  )
}
