'use client'

import { useState } from 'react'
import BigNumber from 'bignumber.js'
import { AssetSelect } from '@/components/asset-select'
import { DispenseWidget } from '@/components/dispense-widget'
import { FormSettings, ExpirationSetting, FeeRateSetting, SlippageSetting } from '@/components/form-settings'
import { useHomeTrade, type Pick } from '@/components/home/trade-state'
import { Receipts } from '@/components/receipt'
import { LimitWidget } from '@/components/limit-widget'
import { SwapWidget } from '@/components/swap-widget'
import { trackOnce } from '@/lib/analytics'
import { useUsdPer } from '@/components/home/use-pick'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { openOrders } from '@/lib/open-offers'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useFeeRate, useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { useFormSettings } from '@/lib/hooks/useFormSettings'
import { lotsLeft } from '@/lib/dispenser-route'
import { openingAmount } from '@/lib/opening-amount'
import { poolOffers } from '@/lib/pool-offers'
import type { TradePlan } from '@/lib/trade-plan'
import type { Dispenser } from '@/types/trading'

/** Where a trade goes: through a pool, into the order book, or to a dispenser. */
type Way = 'swap' | 'limit' | 'btc'
const WAY: Record<Way, string> = { swap: 'Swap', limit: 'Order', btc: 'Dispenser' }

interface Leg { name: string; label: string }
const XCP: Leg = { name: 'XCP', label: 'XCP' }
const BTC: Leg = { name: 'BTC', label: 'BTC' }

/** Smallest payment the network will carry, which a cheap token's single unit can fall short of. */
const DUST_SATS = 546

/** What to open a dispenser on: this many, or as many as make a payment, in whole lots and no more than it holds. */
function opensOn(d: Dispenser, amount: string): string {
  const least = BigNumber.max(1, new BigNumber(DUST_SATS).dividedBy(d.satoshirate).integerValue(BigNumber.ROUND_CEIL))
  const lots = BigNumber.max(least, BigNumber.min(new BigNumber(amount).dividedBy(d.give_quantity_normalized).integerValue(BigNumber.ROUND_CEIL), lotsLeft(d)))
  return lots.times(d.give_quantity_normalized).toFixed()
}

/** What is being traded and against what. Everything the three forms have in common, so changing one part keeps the rest. */
interface Setup {
  side: 'buy' | 'sell'
  token: Leg
  /** The other side of it. Null means whatever this asset trades best against, until someone chooses. */
  money: Leg | null
  /** An order rather than a swap, for a pair with a pool to do either in; without one it is always an order. Null goes with whatever `money` turns out to be. */
  limit: boolean | null
  seller: string | null
}

function fromPlan(plan: TradePlan): Setup {
  if (plan.kind === 'order') return { side: plan.side, limit: true, token: { name: plan.asset, label: plan.label }, money: { name: plan.quote, label: plan.quoteLabel }, seller: null }
  if (plan.kind !== 'swap') return { side: plan.kind === 'vend' ? 'sell' : 'buy', limit: plan.kind === 'vend', token: { name: plan.asset, label: plan.label }, money: BTC, seller: plan.kind === 'dispenser' ? plan.address : null }
  const [give, get] = [{ name: plan.give, label: plan.giveLabel }, { name: plan.get, label: plan.getLabel }]
  return get.name === 'XCP' ? { side: 'sell', limit: false, token: give, money: get, seller: null } : { side: 'buy', limit: false, token: get, money: give, seller: null }
}

/**
 * The trade card: the site's real forms, not a picture of them. Every trade is
 * the same two amounts, what you pay above what you get. Bitcoin, XCP or
 * anything else is just what it is paid in, and which of dispensers, the pool
 * and open orders it goes through follows from that.
 * Picking a row anywhere on the page sets it up, so nobody loses the list they
 * were reading.
 */
export function HomeTrade({ asset }: { asset?: Leg }) {
  const trade = useHomeTrade()
  // Remounting per pick lets each form open on its values and own them from there.
  return (
    <Receipts about={trade?.version}>
      <TradeCard key={trade?.version ?? 0} asset={asset} pick={trade?.pick ?? null} onChange={(token) => trade?.follow({ asset: token.name, label: token.label })} />
    </Receipts>
  )
}

function TradeCard({ asset, pick, onChange }: { /** The page's own asset, for the forms to start from. */ asset?: Leg; pick: Pick | null; /** Something was changed here, so the row it started from no longer describes it. */ onChange: (token: Leg) => void }) {
  const plan = pick?.plan
  const [setup, setSetup] = useState<Setup>(() => plan ? fromPlan(plan) : { side: 'buy', limit: null, token: asset ?? XCP, money: null, seller: null })
  /** Counts changes of direction made here, after which an amount already typed means something else. */
  const [turn, setTurn] = useState(0)
  const [choosingMoney, setChoosingMoney] = useState(false)
  const { side, token, seller } = setup
  // XCP is what the rest are priced in, so by itself it only trades against bitcoin.
  const plain = token.name === 'XCP'
  const { pools: venues, isLoading: venuesLoading } = useAssetPoolVenue(plain ? null : token.name)
  const { info } = useAssetInfo(token.name || null)
  const { dispensers, isLoading, failed: sellersFailed, retry: retrySellers } = useAssetDispensers(token.name, 200)
  const inStock = dispensers.filter((d) => Number(d.give_remaining) > 0)
  const height = useLatestBlock()?.height ?? null
  const usdPer = useUsdPer()
  const { orders, isLoading: ordersLoading } = useLatestOrders('open', plain ? null : { baseAsset: token.name, includeTotal: false })
  /** The cheapest order in XCP, and whether it beats every dispenser. */
  const asks = openOrders(orders, height).flatMap((r) => r.asset === token.name && r.tone === 'sell' && r.paid?.asset === 'XCP' && r.amount ? [r.paid.amount / r.amount] : [])
  const xcpPool = venues.find((p) => p.counter_asset === 'XCP')
  /** The least anyone wants for one in XCP, from an order or the pool, and whether it beats every dispenser. */
  const inXcp = Math.min(...asks, xcpPool && xcpPool.asset_reserve > 0 ? xcpPool.counter_reserve / xcpPool.asset_reserve : Infinity)
  const inBtc = Math.min(...inStock.map((d) => Number(d.price_normalized)))
  const opening = openingAmount(Math.min(usdPer.XCP != null ? inXcp * usdPer.XCP : Infinity, usdPer.BTC != null ? inBtc * usdPer.BTC : Infinity))
  const xcpWins = inXcp < Infinity && (inStock.length === 0 || usdPer.XCP == null || usdPer.BTC == null
    || inXcp * usdPer.XCP <= inBtc * usdPer.BTC)
  /** Wherever it is cheapest to buy. Selling is for XCP, now if there is a pool to sell to. */
  const usual = (): { money: Leg; limit: boolean } | null => {
    if (plain) return { money: BTC, limit: side === 'sell' }
    if (venuesLoading) return null
    if (side === 'sell') return { money: XCP, limit: !xcpPool }
    if (isLoading || ordersLoading) return null
    return inStock.length > 0 && !xcpWins ? { money: BTC, limit: false } : { money: XCP, limit: !xcpPool }
  }
  const deal = setup.money ? { money: setup.money, limit: setup.limit ?? false } : usual()
  const money = deal?.money ?? XCP
  const pool = venues.find((p) => p.counter_asset === money.name)
  const way: Way | null = !deal ? null : money.name === 'BTC' ? 'btc' : deal.limit ? 'limit' : pool ? 'swap' : venuesLoading ? null : 'limit'
  /** The pool a swap would go through, whatever the trade is priced in now. */
  const swapPool = pool ?? xcpPool ?? venues[0]
  const settings = useFormSettings()
  const suggested = useFeeRate()
  /** Once the form is about something else, the row it started from no longer describes it. */
  const change = (next: Partial<Setup>) => {
    trackOnce('trade started')
    setSetup({ ...setup, ...(deal && { money, limit: deal.limit }), ...next })
    onChange(next.token ?? token)
  }
  const go = (to: Way) => {
    if (to === way) return
    if (to === 'btc') return change({ money: BTC, limit: side === 'sell', seller: null })
    if (to === 'limit') return change({ money: way === 'btc' ? XCP : money, limit: true, seller: null })
    if (swapPool) change({ money: { name: swapPool.counter_asset, label: swapPool.counter_asset }, limit: false, seller: null })
  }
  const turnTo = (to: Setup['side']) => {
    if (to === side) return
    setTurn(turn + 1)
    // What it trades best against can differ each way, so an unmade choice stays unmade.
    setSetup({ ...setup, side: to, seller: null, ...(money.name === 'BTC' && setup.money ? { money: null, limit: null } : {}) })
    onChange(token)
  }
  const flip = () => turnTo(side === 'buy' ? 'sell' : 'buy')
  const other = side === 'buy' ? 'sell' : 'buy'
  /** Trades the two ends, which is what picking the far end's asset for this one asks for. */
  const swapEnds = () => {
    setTurn(turn + 1)
    change({ side: other, money, limit: money.name === 'BTC' ? other === 'sell' : deal?.limit ?? false, seller: null })
  }
  const pickToken = (name: string, longname: string | null) => {
    if (name === token.name) return
    if (name === money.name) return swapEnds()
    const picked = { name, label: longname ?? name }
    // Bitcoin, or XCP against something else, is what the far end is priced in: the same trade named from there.
    if (name === 'BTC') return change({ token: money, money: BTC, side: other, limit: other === 'sell', seller: null })
    if (name === 'XCP' && money.name !== 'BTC') return change({ token: money, money: XCP, side: other, limit: false, seller: null })
    const keeps = setup.money && !['BTC', 'XCP'].includes(money.name) && money.name !== name && name !== 'XCP'
    change({ token: picked, seller: null, ...(keeps ? {} : { money: null, limit: null }) })
  }
  const pickMoney = (name: string, longname: string | null) => {
    if (name === money.name) return
    if (name === token.name) return swapEnds()
    const picked = { name, label: longname ?? name }
    // Trading XCP for anything but bitcoin is that thing's market, seen from the other side.
    if (plain) return change({ token: picked, money: XCP, side: other, limit: false, seller: null })
    change({ money: picked, limit: name === 'BTC' ? side === 'sell' : way === 'btc' ? !venues.some((p) => p.counter_asset === name) : way === 'limit', seller: null })
  }

  const units = inStock.filter((d) => Number(d.give_quantity_normalized) === 1)
  const pinned = seller ? inStock.find((d) => d.source === seller) : undefined
  // A chosen seller may sell in lots the ordinary list leaves out.
  const offered = pinned ? inStock : units.length > 0 ? units : inStock
  /** The order that was picked, while the form is still about it. */
  const picked = plan?.kind === 'order' && plan.asset === token.name && plan.quote === money.name && plan.side === side ? plan : undefined
  const [give, get] = side === 'buy' ? [money, token] : [token, money]
  const poolRow = pool && info && poolOffers(token.name, token.label, pool, info.divisible).find((r) => r.tone === (side === 'buy' ? 'sell' : 'buy'))
  const poolPrice = poolRow?.paid && poolRow.amount ? poolRow.paid.amount / poolRow.amount : null

  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-center gap-2">
        <div role="group" aria-label="Side" className="flex flex-1 rounded-2xl bg-zinc-800/50 p-1">
          {(['buy', 'sell'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={side === s}
              onClick={() => turnTo(s)}
              className={`h-11 flex-1 rounded-xl text-[17px] font-semibold transition-colors ${side !== s ? 'text-zinc-400 hover:text-zinc-100' : s === 'buy' ? 'bg-zinc-700/70 text-green-400' : 'bg-zinc-700/70 text-red-400'}`}
            >
              {s === 'buy' ? 'Buy' : 'Sell'}
            </button>
          ))}
        </div>
        <FormSettings>
          {way === 'swap' && (
            <SlippageSetting
              value={settings.customSlippage}
              onChange={settings.setCustomSlippage}
              auto={settings.slippageAuto}
              onAutoChange={settings.setSlippageAuto}
              effective={settings.slippage}
            />
          )}
          <FeeRateSetting value={settings.feeRate} onChange={settings.setFeeRate} suggested={suggested} />
          {way !== 'btc' && <ExpirationSetting value={settings.expiration} onChange={settings.setExpiration} />}
        </FormSettings>
      </div>
      {/* XCP itself only trades at dispensers. It says so, which also keeps the form in one place from asset to asset. */}
      <div role="group" aria-label="Where" className="mb-2 flex min-h-10 items-center rounded-2xl bg-zinc-950/60 p-1">
        {((plain ? ['btc'] : [...(swapPool ? ['swap'] : []), 'limit', 'btc']) as Way[]).map((to) => (
          <button
            key={to}
            type="button"
            aria-pressed={way === to}
            // Nobody is selling one for bitcoin.
            disabled={to === 'btc' && way !== 'btc' && side === 'buy' && !isLoading && inStock.length === 0}
            onClick={() => go(to)}
            className={`h-9 flex-1 rounded-xl px-3 font-medium transition-colors ${way === to ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 enabled:hover:text-zinc-100 disabled:text-zinc-600'}`}
          >
            {WAY[to]}
          </button>
        ))}
      </div>
      {way == null && <div aria-busy="true" className="h-[23rem]" />}
      {way === 'swap' && (
        <SwapWidget
          // An amount belongs to the pair it was typed for. The arrow carries it over itself.
          key={`${turn}:${token.name}/${money.name}`}
          side={side}
          giveAsset={give.name}
          getAsset={get.name}
          giveLabel={give.label}
          getLabel={get.label}
          onSelect={(leg, name, longname) => ((leg === 'give') === (side === 'buy') ? pickMoney : pickToken)(name, longname)}
          onFlip={() => change({ side: side === 'buy' ? 'sell' : 'buy' })}
          onNamePrice={() => go('limit')}
          seedAmount={opening}
          slippage={settings.slippage}
          slippageAuto={settings.slippageAuto}
          onAutoSlippage={settings.setAutoSlippage}
          feeRate={settings.feeRate}
          expiration={settings.expiration}
        />
      )}
      {way === 'btc' && (
        <DispenseWidget
          key={`${side}:${token.name}:${pinned?.tx_hash ?? 'any'}`}
          asset={token.name}
          assetLabel={token.label}
          onAssetChange={pickToken}
          onMoney={() => setChoosingMoney(true)}
          onFlip={flip}
          dispensers={side === 'buy' ? offered : units.length > 0 ? units : inStock}
          dispensersLoading={isLoading}
          onRetry={sellersFailed ? retrySellers : undefined}
          pinnedAddress={pinned ? seller : null}
          pickGone={!!seller && !pinned && !isLoading && !sellersFailed}
          seedAmount={side === 'sell' ? opening : pinned ? opensOn(pinned, opening) : offered[0] && opensOn(offered[0], opening)}
          mode={side}
          feeRate={settings.feeRate}
          lotOnly={units.length === 0 && inStock.length > 0}
          onNamePrice={() => go('limit')}
        />
      )}
      {way === 'limit' && (
        <LimitWidget
          // A price named for one asset must never carry over to another.
          key={`${token.name}/${money.name}:${side}`}
          asset={token.name}
          assetLabel={token.label}
          onAssetChange={pickToken}
          quoteAsset={money.name}
          quoteLabel={money.label}
          onMoney={() => setChoosingMoney(true)}
          onFlip={flip}
          side={side}
          expiration={settings.expiration}
          poolPrice={poolPrice}
          seedPrice={picked?.price}
          seedAmount={picked?.amount || opening}
          unconfirmed={picked != null && pick?.waiting}
        />
      )}
      <AssetSelect open={choosingMoney} onOpenChange={setChoosingMoney} onSelect={pickMoney} source="money" />
    </div>
  )
}
