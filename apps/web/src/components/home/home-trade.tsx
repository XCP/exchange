'use client'

import { useState } from 'react'
import BigNumber from 'bignumber.js'
import { DispenseWidget } from '@/components/dispense-widget'
import { FormSettings, ExpirationSetting, FeeRateSetting, SlippageSetting } from '@/components/form-settings'
import { useHomeTrade, type Pick } from '@/components/home/trade-state'
import { LimitWidget } from '@/components/limit-widget'
import { SwapWidget } from '@/components/swap-widget'
import { useAssetPoolVenue } from '@/lib/hooks/useAssetPoolVenue'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useFeeRate } from '@/lib/hooks/useNetworkInfo'
import { useFormSettings } from '@/lib/hooks/useFormSettings'
import { usePools } from '@/lib/hooks/usePools'
import type { Dispenser } from '@/types/trading'

interface Leg { name: string; label: string }
const XCP: Leg = { name: 'XCP', label: 'XCP' }
type Mode = 'swap' | 'buy' | 'limit'

/** Smallest payment the network will carry, which a cheap token's single unit can fall short of. */
const DUST_SATS = 546

/** The least worth buying from a dispenser: one lot, or as many as make a payment. */
function smallestBuy(d: Dispenser): string {
  const lots = BigNumber.max(1, new BigNumber(DUST_SATS).dividedBy(d.satoshirate).integerValue(BigNumber.ROUND_CEIL))
  return lots.times(d.give_quantity_normalized).toFixed()
}

/**
 * The homepage's trade card: the site's real forms, not a picture of them.
 *
 * Swap opens against the busiest XCP pool so there is a live quote to look at
 * the moment an amount is typed. Picking a row anywhere on the page sets the
 * matching form up here, so nobody loses the list they were reading.
 */
export function HomeTrade({ asset }: { asset?: Leg }) {
  const trade = useHomeTrade()
  // Remounting per pick lets each form open on its values and own them from there.
  return <TradeCard key={trade?.version ?? 0} asset={asset} pick={trade?.pick ?? null} onClear={() => trade?.clear()} />
}

function TradeCard({ asset, pick, onClear }: { /** The page's own asset, for the forms to start from. */ asset?: Leg; pick: Pick | null; onClear: () => void }) {
  const plan = pick?.plan
  const token = asset && asset.name !== 'XCP' ? asset : null
  const [picked, setMode] = useState<Mode | null>(plan?.kind === 'order' ? 'limit' : plan ? (plan.kind === 'swap' ? 'swap' : 'buy') : token ? null : asset ? 'buy' : 'swap')
  // With a pool there is a price to be had now, usually far better than the few orders left waiting; without one, name your own.
  const { pools: venues } = useAssetPoolVenue(picked == null ? token?.name : null)
  const mode = picked ?? (venues.some((p) => p.counter_asset === 'XCP') ? 'swap' : 'limit')
  const [chosen, setChosen] = useState<{ give: Leg; get: Leg } | null>(
    plan?.kind === 'swap' ? { give: { name: plan.give, label: plan.giveLabel }, get: { name: plan.get, label: plan.getLabel } } : token ? { give: XCP, get: token } : null,
  )
  const [buying, setBuying] = useState<Leg>(plan?.kind === 'dispenser' || plan?.kind === 'buy' ? { name: plan.asset, label: plan.label } : token ?? XCP)
  const [seller, setSeller] = useState<string | null>(plan?.kind === 'dispenser' ? plan.address : null)
  const [order, setOrder] = useState<{ side: 'buy' | 'sell'; base: Leg | null; quote: Leg }>(
    plan?.kind === 'order'
      ? { side: plan.side, base: { name: plan.asset, label: plan.label }, quote: { name: plan.quote, label: plan.quoteLabel } }
      : { side: 'buy', base: token, quote: XCP },
  )
  const settings = useFormSettings()
  const suggested = useFeeRate()
  const { pools } = usePools(0, 10, 'volume_30d_value', 'desc', { status: 'active' })
  const { dispensers, isLoading } = useAssetDispensers(mode === 'buy' ? buying.name : '', 200)

  const busiest = pools.find((p) => p.asset_a === 'XCP' || p.asset_b === 'XCP')
  const counter = busiest ? (busiest.asset_a === 'XCP' ? busiest.asset_b : busiest.asset_a) : ''
  const busy = { name: counter, label: counter }
  const { give, get } = chosen ?? { give: XCP, get: busy }
  const base = order.base ?? busy

  const inStock = dispensers.filter((d) => Number(d.give_remaining) > 0)
  const units = inStock.filter((d) => Number(d.give_quantity_normalized) === 1)
  const pinned = seller ? inStock.find((d) => d.source === seller) : undefined
  // A chosen seller may sell in lots the ordinary list leaves out.
  const offered = pinned ? inStock : units.length > 0 ? units : inStock
  /** Once the form is about something else, the row it started from no longer describes it. */
  const moveOn = () => { setSeller(null); onClear() }

  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-center gap-1">
        {([['swap', 'Swap'], ['buy', 'Buy with BTC'], ['limit', 'Limit']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => { if (id !== mode) { setMode(id); moveOn() } }}
            className={`h-10 rounded-full px-4 text-[15px] font-medium transition-colors ${
              mode === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto">
          <FormSettings>
            {mode === 'swap' && (
              <SlippageSetting
                value={settings.customSlippage}
                onChange={settings.setCustomSlippage}
                auto={settings.slippageAuto}
                onAutoChange={settings.setSlippageAuto}
                effective={settings.slippage}
              />
            )}
            <FeeRateSetting value={settings.feeRate} onChange={settings.setFeeRate} suggested={suggested} />
            {mode !== 'buy' && <ExpirationSetting value={settings.expiration} onChange={settings.setExpiration} />}
          </FormSettings>
        </span>
      </div>
      {mode === 'limit' && !pick && (
        <div role="group" aria-label="Side" className="mb-2 flex rounded-full bg-zinc-900/60 p-1">
          {(['buy', 'sell'] as const).map((side) => (
            <button
              key={side}
              type="button"
              aria-pressed={order.side === side}
              onClick={() => setOrder({ ...order, side })}
              className={`h-10 flex-1 rounded-full font-semibold transition-colors ${order.side === side ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`}
            >
              {side === 'buy' ? 'Buy' : 'Sell'}
            </button>
          ))}
        </div>
      )}
      {mode === 'swap' && (
        <SwapWidget
          giveAsset={give.name}
          getAsset={get.name}
          giveLabel={give.label}
          getLabel={get.label}
          onSelect={(leg, name, longname) => { setChosen({ give, get, [leg]: { name, label: longname ?? name } }); onClear() }}
          onFlip={() => { setChosen({ give: get, get: give }); onClear() }}
          slippage={settings.slippage}
          slippageAuto={settings.slippageAuto}
          onAutoSlippage={settings.setAutoSlippage}
          feeRate={settings.feeRate}
          expiration={settings.expiration}
        />
      )}
      {mode === 'buy' && (
        <DispenseWidget
          key={pinned?.tx_hash ?? 'any'}
          asset={buying.name}
          assetLabel={buying.label}
          onAssetChange={(name, longname) => { setBuying({ name, label: longname ?? name }); moveOn() }}
          dispensers={offered}
          dispensersLoading={isLoading}
          showLadder={false}
          pinnedAddress={pinned ? seller : null}
          seedAmount={pinned && smallestBuy(pinned)}
          mode="buy"
          feeRate={settings.feeRate}
          lotOnly={units.length === 0 && inStock.length > 0}
        />
      )}
      {mode === 'limit' && (
        <LimitWidget
          asset={base.name}
          assetLabel={base.label}
          onAssetChange={(name, longname) => { setOrder({ ...order, base: { name, label: longname ?? name } }); onClear() }}
          quoteAsset={order.quote.name}
          quoteLabel={order.quote.label}
          onQuoteChange={(name, longname) => { setOrder({ ...order, quote: { name, label: longname ?? name } }); onClear() }}
          side={order.side}
          expiration={settings.expiration}
          compact
          seedPrice={plan?.kind === 'order' ? plan.price : undefined}
          seedAmount={plan?.kind === 'order' ? plan.amount : undefined}
        />
      )}
      {mode === 'limit' && pick?.waiting && plan?.kind === 'order' && (
        <p className="mt-2 px-2 text-sm text-zinc-400">
          That offer is still waiting for a block. If it is taken or never arrives, your order stays open.
        </p>
      )}
    </div>
  )
}
