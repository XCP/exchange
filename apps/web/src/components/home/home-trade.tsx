'use client'

import { useState } from 'react'
import BigNumber from 'bignumber.js'
import { DispenseWidget } from '@/components/dispense-widget'
import { FormSettings, ExpirationSetting, FeeRateSetting, SlippageSetting } from '@/components/form-settings'
import { useHomeTrade, type Pick } from '@/components/home/trade-state'
import { LimitWidget } from '@/components/limit-widget'
import { SwapWidget } from '@/components/swap-widget'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useFeeRate } from '@/lib/hooks/useNetworkInfo'
import { useFormSettings } from '@/lib/hooks/useFormSettings'
import { usePools } from '@/lib/hooks/usePools'
import { poolOffers } from '@/lib/pool-offers'
import type { Way } from '@/lib/trade-link'
import type { TradePlan } from '@/lib/trade-plan'
import type { Dispenser } from '@/types/trading'

interface Leg { name: string; label: string }
const XCP: Leg = { name: 'XCP', label: 'XCP' }

/** Smallest payment the network will carry, which a cheap token's single unit can fall short of. */
const DUST_SATS = 546

/** The least worth buying from a dispenser: one lot, or as many as make a payment. */
function smallestBuy(d: Dispenser): string {
  const lots = BigNumber.max(1, new BigNumber(DUST_SATS).dividedBy(d.satoshirate).integerValue(BigNumber.ROUND_CEIL))
  return lots.times(d.give_quantity_normalized).toFixed()
}

/** What is being traded, which way, and how. Everything the three forms have in common, so changing how keeps the rest. */
interface Setup {
  side: 'buy' | 'sell'
  /** Null until it is known what this asset trades through. */
  way: Way | null
  token: Leg
  /** The other side of it, when that is not bitcoin. */
  money: Leg
  seller: string | null
}

function fromPlan(plan: TradePlan): Setup {
  if (plan.kind === 'order') return { side: plan.side, way: 'limit', token: { name: plan.asset, label: plan.label }, money: { name: plan.quote, label: plan.quoteLabel }, seller: null }
  if (plan.kind !== 'swap') return { side: plan.kind === 'vend' ? 'sell' : 'buy', way: 'btc', token: { name: plan.asset, label: plan.label }, money: XCP, seller: plan.kind === 'dispenser' ? plan.address : null }
  const [give, get] = [{ name: plan.give, label: plan.giveLabel }, { name: plan.get, label: plan.getLabel }]
  return get.name === 'XCP' ? { side: 'sell', way: 'swap', token: give, money: get, seller: null } : { side: 'buy', way: 'swap', token: get, money: give, seller: null }
}

/**
 * The trade card: the site's real forms, not a picture of them. Buy or sell
 * comes first, because that is what someone arrives knowing; how comes second.
 * Picking a row anywhere on the page sets it up, so nobody loses the list they
 * were reading.
 */
export function HomeTrade({ asset }: { asset?: Leg }) {
  const trade = useHomeTrade()
  // Remounting per pick lets each form open on its values and own them from there.
  return <TradeCard key={trade?.version ?? 0} asset={asset} pick={trade?.pick ?? null} onClear={() => trade?.clear()} />
}

function TradeCard({ asset, pick, onClear }: { /** The page's own asset, for the forms to start from. */ asset?: Leg; pick: Pick | null; onClear: () => void }) {
  const plan = pick?.plan
  const [setup, setSetup] = useState<Setup>(() => plan ? fromPlan(plan) : { side: 'buy', way: asset && asset.name !== 'XCP' ? null : 'btc', token: asset ?? XCP, money: XCP, seller: null })
  /** Counts changes of direction made here, after which an amount already typed means something else. */
  const [turn, setTurn] = useState(0)
  const { side, token, money, seller } = setup
  const { pools: venues, isLoading: venuesLoading } = useAssetPoolVenue(token.name === 'XCP' ? null : token.name)
  const { info } = useAssetInfo(token.name || null)
  const { dispensers, isLoading } = useAssetDispensers(setup.way === 'limit' || setup.way === 'swap' ? '' : token.name, 200)
  // With a pool there is a price to be had now, usually far better than the few orders left waiting. Without one, most sell by order.
  const way = setup.way ?? (venuesLoading ? null : venues.some((p) => p.counter_asset === 'XCP') ? 'swap' : 'limit')
  const settings = useFormSettings()
  const suggested = useFeeRate()
  const { pools } = usePools(0, 10, 'volume_30d_value', 'desc', { status: 'active' })
  const busiest = pools.find((p) => p.asset_a === 'XCP' || p.asset_b === 'XCP')
  const busy = busiest ? (busiest.asset_a === 'XCP' ? busiest.asset_b : busiest.asset_a) : ''

  /** Once the form is about something else, the row it started from no longer describes it. */
  const change = (next: Partial<Setup>, about = true) => {
    setSetup({ ...setup, way, ...next })
    if (about) onClear()
  }
  const go = (to: Way) => {
    if (to === way) return
    // XCP is what the others are priced in, so swapping it or naming a price takes something else to trade.
    change({ way: to, seller: null, ...(to !== 'btc' && token.name === 'XCP' ? { token: { name: busy, label: busy }, money: XCP } : {}) })
  }
  const turnTo = (to: Setup['side']) => {
    if (to === side) return
    setTurn(turn + 1)
    change({ side: to, way, seller: null })
  }
  /** Puts an asset on one leg. XCP is always the money, whichever leg it was put on, and picking the other leg's asset swaps them round. */
  const put = (leg: 'token' | 'money', name: string, longname: string | null) => {
    const picked = { name, label: longname ?? name }
    const [other, twin] = leg === 'token' ? [money, 'money' as const] : [token, 'token' as const]
    const next = other.name === name ? { token: money, money: token } : { token, money, [leg]: picked, [twin]: other }
    const turned = next.token.name === 'XCP' && next.money.name !== 'XCP'
    const flip = (other.name === name) !== turned
    change({ ...(turned ? { token: next.money, money: next.token } : next), side: flip && way === 'swap' ? (side === 'buy' ? 'sell' : 'buy') : side, seller: null })
  }

  const inStock = dispensers.filter((d) => Number(d.give_remaining) > 0)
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
      <div className="mb-2 flex items-center gap-1">
        {([['swap', 'Swap'], ['btc', side === 'buy' ? 'With BTC' : 'For BTC'], ['limit', 'Limit']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={way === id}
            title={{ swap: 'Trade now at the going rate', btc: side === 'buy' ? 'Buy from a dispenser with bitcoin' : 'Open a dispenser that sells for bitcoin', limit: 'Name your price and wait for a taker' }[id]}
            onClick={() => go(id)}
            className={`h-10 rounded-full px-4 font-medium transition-colors ${way === id ? 'bg-zinc-800 text-zinc-50' : 'text-zinc-400 hover:text-zinc-100'}`}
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
          key={turn}
          side={side}
          giveAsset={give.name}
          getAsset={get.name}
          giveLabel={give.label}
          getLabel={get.label}
          onSelect={(leg, name, longname) => put((leg === 'give') === (side === 'buy') ? 'money' : 'token', name, longname)}
          onFlip={() => change({ side: side === 'buy' ? 'sell' : 'buy' })}
          onNamePrice={() => go('limit')}
          slippage={settings.slippage}
          slippageAuto={settings.slippageAuto}
          onAutoSlippage={settings.setAutoSlippage}
          feeRate={settings.feeRate}
          expiration={settings.expiration}
        />
      )}
      {way === 'btc' && (
        <DispenseWidget
          key={`${side}:${pinned?.tx_hash ?? 'any'}`}
          asset={token.name}
          assetLabel={token.label}
          onAssetChange={(name, longname) => change({ token: { name, label: longname ?? name }, seller: null })}
          dispensers={side === 'buy' ? offered : units.length > 0 ? units : inStock}
          dispensersLoading={isLoading}
          showLadder={false}
          pinnedAddress={pinned ? seller : null}
          seedAmount={pinned && smallestBuy(pinned)}
          mode={side}
          feeRate={settings.feeRate}
          lotOnly={units.length === 0 && inStock.length > 0}
          onNamePrice={() => go('limit')}
        />
      )}
      {way === 'limit' && (
        <LimitWidget
          // A price named for one asset must never carry over to another.
          key={`${token.name}/${money.name}`}
          asset={token.name}
          assetLabel={token.label}
          onAssetChange={(name, longname) => put('token', name, longname)}
          quoteAsset={money.name}
          quoteLabel={money.label}
          onQuoteChange={(name, longname) => put('money', name, longname)}
          side={side}
          expiration={settings.expiration}
          compact
          poolPrice={poolPrice}
          seedPrice={plan?.kind === 'order' && plan.asset === token.name ? plan.price : undefined}
          seedAmount={plan?.kind === 'order' && plan.asset === token.name ? plan.amount : undefined}
        />
      )}
      {way === 'limit' && pick?.waiting && plan?.kind === 'order' && (
        <p className="mt-2 px-2 text-sm text-zinc-400">
          That offer is still waiting for a block. If it is taken or never arrives, your order stays open.
        </p>
      )}
    </div>
  )
}
