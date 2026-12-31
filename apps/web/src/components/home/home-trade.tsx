'use client'

import { useState } from 'react'
import BigNumber from 'bignumber.js'
import { AssetSelect } from '@/components/asset-select'
import { DispenseWidget } from '@/components/dispense-widget'
import { FormSettings, ExpirationSetting, FeeRateSetting, SlippageSetting } from '@/components/form-settings'
import { useHomeTrade, type Pick } from '@/components/home/trade-state'
import { LimitWidget } from '@/components/limit-widget'
import { SwapWidget } from '@/components/swap-widget'
import { useUsdPer } from '@/components/home/use-pick'
import { useLatestOrders } from '@/lib/hooks/useLatestOrders'
import { openOrders } from '@/lib/open-offers'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useFeeRate, useLatestBlock } from '@/lib/hooks/useNetworkInfo'
import { useFormSettings } from '@/lib/hooks/useFormSettings'
import { poolOffers } from '@/lib/pool-offers'
import type { TradePlan } from '@/lib/trade-plan'
import type { Dispenser } from '@/types/trading'

interface Leg { name: string; label: string }
const XCP: Leg = { name: 'XCP', label: 'XCP' }
const BTC: Leg = { name: 'BTC', label: 'BTC' }

/** Smallest payment the network will carry, which a cheap token's single unit can fall short of. */
const DUST_SATS = 546

/** The least worth buying from a dispenser: one lot, or as many as make a payment. */
function smallestBuy(d: Dispenser): string {
  const lots = BigNumber.max(1, new BigNumber(DUST_SATS).dividedBy(d.satoshirate).integerValue(BigNumber.ROUND_CEIL))
  return lots.times(d.give_quantity_normalized).toFixed()
}

/** What is being traded and against what. Everything the three forms have in common, so changing one part keeps the rest. */
interface Setup {
  side: 'buy' | 'sell'
  token: Leg
  /** The other side of it. Null means whatever this asset trades best against, until someone chooses. */
  money: Leg | null
  /** Naming a price rather than taking the one there is. Null goes with whatever `money` turns out to be. */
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
  return <TradeCard key={trade?.version ?? 0} asset={asset} pick={trade?.pick ?? null} onChange={(token) => trade?.follow({ asset: token.name, label: token.label })} />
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
  const { dispensers, isLoading } = useAssetDispensers(setup.money && setup.money.name !== 'BTC' ? '' : token.name, 200)
  const inStock = dispensers.filter((d) => Number(d.give_remaining) > 0)
  const height = useLatestBlock()?.height ?? null
  const usdPer = useUsdPer()
  const { orders, isLoading: ordersLoading } = useLatestOrders('open', plain ? null : { baseAsset: token.name, includeTotal: false })
  /** The cheapest order in XCP, and whether it beats every dispenser. */
  const asks = openOrders(orders, height).flatMap((r) => r.asset === token.name && r.tone === 'sell' && r.paid?.asset === 'XCP' && r.amount ? [r.paid.amount / r.amount] : [])
  const orderWins = asks.length > 0 && (inStock.length === 0 ||
    (usdPer.XCP != null && usdPer.BTC != null && Math.min(...asks) * usdPer.XCP < Math.min(...inStock.map((d) => Number(d.price_normalized))) * usdPer.BTC))
  /** With a pool there is a price to be had now. Without one, whichever is cheaper of an order and a dispenser; failing all, an order asks for one. */
  const usual = (): { money: Leg; limit: boolean } | null => {
    if (plain) return { money: BTC, limit: side === 'sell' }
    if (venuesLoading) return null
    if (venues.some((p) => p.counter_asset === 'XCP')) return { money: XCP, limit: false }
    if (side === 'sell') return { money: XCP, limit: true }
    if (isLoading || ordersLoading) return null
    if (orderWins) return { money: XCP, limit: false }
    return inStock.length > 0 ? { money: BTC, limit: false } : { money: XCP, limit: true }
  }
  const deal = setup.money ? { money: setup.money, limit: setup.limit ?? false } : usual()
  const money = deal?.money ?? XCP
  const way = !deal ? null : money.name === 'BTC' ? 'btc' : deal.limit ? 'limit' : 'swap'
  const settings = useFormSettings()
  const suggested = useFeeRate()
  /** Once the form is about something else, the row it started from no longer describes it. */
  const change = (next: Partial<Setup>) => {
    setSetup({ ...setup, ...(deal && { money, limit: deal.limit }), ...next })
    onChange(next.token ?? token)
  }
  /** Bitcoin has one way each, buying at a seller's price and selling at yours, so asking for either by name means XCP. */
  const go = (limit: boolean) => {
    if (way !== 'btc' && limit === (way === 'limit')) return
    change({ limit, money: way === 'btc' ? XCP : money, seller: null })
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
  const [give, get] = side === 'buy' ? [money, token] : [token, money]
  const pool = venues.find((p) => p.counter_asset === money.name)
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
      </div>
      <div className="mb-2 flex min-h-10 items-center gap-1">
        {/* A bitcoin trade is a dispenser, with nothing to choose. The row stays, so the form does not move. */}
        {way !== 'btc' && ([[false, 'Market', side === 'buy' ? 'Buy now, at the best price on offer' : 'Sell now, at the best price on offer'], [true, 'Limit', 'Set your own price and wait for someone to take it']] as const).map(([limit, label, title]) => (
            <button
              key={label}
              type="button"
              aria-pressed={way !== null && limit === (way === 'limit')}
              title={title}
              onClick={() => go(limit)}
              className={`h-10 rounded-full px-4 font-medium transition-colors ${way !== null && limit === (way === 'limit') ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 hover:text-zinc-100'}`}
            >
              {label}
            </button>
          ))}
        <span className="ml-auto">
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
        </span>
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
          onNamePrice={() => go(true)}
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
          pinnedAddress={pinned ? seller : null}
          pickGone={!!seller && !pinned && !isLoading}
          seedAmount={pinned && smallestBuy(pinned)}
          mode={side}
          feeRate={settings.feeRate}
          lotOnly={units.length === 0 && inStock.length > 0}
          onNamePrice={() => go(true)}
        />
      )}
      {way === 'limit' && (
        <LimitWidget
          // A price named for one asset must never carry over to another.
          key={`${token.name}/${money.name}`}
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
          seedPrice={plan?.kind === 'order' && plan.asset === token.name ? plan.price : undefined}
          seedAmount={plan?.kind === 'order' && plan.asset === token.name ? plan.amount : undefined}
        />
      )}
      <AssetSelect open={choosingMoney} onOpenChange={setChoosingMoney} onSelect={pickMoney} source="money" />
      {way === 'limit' && pick?.waiting && plan?.kind === 'order' && (
        <p className="mt-2 px-2 text-sm text-zinc-400">
          Offer not confirmed yet
        </p>
      )}
    </div>
  )
}
