'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { DispenseWidget } from '@/components/dispense-widget'
import { FormSettings, ExpirationSetting, FeeRateSetting, SlippageSetting } from '@/components/form-settings'
import { SwapWidget } from '@/components/swap-widget'
import { useAssetDispensers } from '@/lib/hooks/useAssetDispensers'
import { useFeeRate } from '@/lib/hooks/useNetworkInfo'
import { useFormSettings } from '@/lib/hooks/useFormSettings'
import { usePools } from '@/lib/hooks/usePools'
import { pairPath } from '@/lib/trade-routes'

interface Leg { name: string; label: string }
const XCP: Leg = { name: 'XCP', label: 'XCP' }

/**
 * The homepage's trade card: the site's real forms, not a picture of them.
 *
 * Swap opens against the busiest XCP pool so there is a live quote to look at
 * the moment an amount is typed. Buy opens on XCP itself, paid in bitcoin.
 */
export function HomeTrade() {
  const router = useRouter()
  const [mode, setMode] = useState<'swap' | 'buy'>('swap')
  const [chosen, setChosen] = useState<{ give: Leg; get: Leg } | null>(null)
  const settings = useFormSettings()
  const suggested = useFeeRate()
  const { pools } = usePools(0, 10, 'volume_30d_value', 'desc', { status: 'active' })
  const { dispensers, isLoading } = useAssetDispensers(mode === 'buy' ? 'XCP' : '')

  const busiest = pools.find((p) => p.asset_a === 'XCP' || p.asset_b === 'XCP')
  const counter = busiest ? (busiest.asset_a === 'XCP' ? busiest.asset_b : busiest.asset_a) : ''
  const { give, get } = chosen ?? { give: XCP, get: { name: counter, label: counter } }

  const select = (leg: 'give' | 'get', name: string, longname: string | null) => {
    const next = { give, get, [leg]: { name, label: longname ?? name } }
    setChosen(next)
  }

  const inStock = dispensers.filter((d) => Number(d.give_remaining) > 0)
  const units = inStock.filter((d) => Number(d.give_quantity_normalized) === 1)

  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-center gap-1">
        {([['swap', 'Swap'], ['buy', 'Buy with BTC']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => setMode(id)}
            className={`h-10 rounded-full px-4 text-[15px] font-medium transition-colors ${
              mode === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => router.push(pairPath('/limit', get.name && get.name !== 'XCP' ? get.label : null, null))}
          className="h-10 rounded-full px-4 text-[15px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
        >
          Limit
        </button>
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
            {mode === 'swap' && <ExpirationSetting value={settings.expiration} onChange={settings.setExpiration} />}
          </FormSettings>
        </span>
      </div>
      {mode === 'swap' ? (
        <SwapWidget
          giveAsset={give.name}
          getAsset={get.name}
          giveLabel={give.label}
          getLabel={get.label}
          onSelect={select}
          onFlip={() => setChosen({ give: get, get: give })}
          slippage={settings.slippage}
          slippageAuto={settings.slippageAuto}
          onAutoSlippage={settings.setAutoSlippage}
          feeRate={settings.feeRate}
          expiration={settings.expiration}
        />
      ) : (
        <DispenseWidget
          asset="XCP"
          assetLabel="XCP"
          onAssetChange={(asset, longname) => router.push(pairPath('/buy', longname ?? asset, null))}
          dispensers={units.length > 0 ? units : inStock}
          dispensersLoading={isLoading}
          showLadder={false}
          pinnedAddress={null}
          mode="buy"
          feeRate={settings.feeRate}
          lotOnly={units.length === 0 && inStock.length > 0}
        />
      )}
    </div>
  )
}
