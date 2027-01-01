'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import Link from 'next/link'
import { AssetSelect } from '@/components/asset-select'
import { AssetArt } from '@/components/home/live-table'
import { Empty, MORE_BUTTON, useStretch, Waiting } from '@/components/list-parts'
import { Dialog } from '@/components/ui/dialog'
import { AmountField, AssetChip, CTA, Panel, PanelSection, SelectAssetChip } from '@/components/ui/form-kit'
import { FormNotice } from '@/components/ui/form-notice'
import { useDisplayPreferences } from '@/lib/display-preferences'
import { useAssetInfo } from '@/lib/hooks/useAssetInfo'
import { useBalance } from '@/lib/hooks/useBalance'
import { useUtxoBalances } from '@/lib/hooks/useUtxoBalances'
import { useCompose } from '@/lib/wallet/useCompose'
import { COMPOSE_STATUS_LABELS } from '@/utils/constants'
import { big, fieldError, sanitizeAmountInput, toBase } from '@/utils/numeric'

const BUTTON = 'relative flex h-10 shrink-0 items-center justify-center rounded-full bg-zinc-800 px-4 font-medium text-zinc-100 transition-colors hover:bg-zinc-700'

/** Tokens tied to one coin in the wallet, which is how they are sold on digirare. */
export function PortfolioAttached({ address, mine }: { address: string; mine: boolean }) {
  const { balances, isLoading, error, mutate } = useUtxoBalances(address)
  const { quantity } = useDisplayPreferences()
  const [attaching, setAttaching] = useState(false)
  const [rows, more] = useStretch(balances, 25)
  const attach = mine && <button type="button" onClick={() => setAttaching(true)} className={MORE_BUTTON}>Attach a token</button>
  return (
    <>
      {isLoading ? <Waiting rows={8} /> : !rows.length ? (error ? <Empty action={<button type="button" onClick={() => void mutate()} className={MORE_BUTTON}>Retry</button>}>Could not load attached tokens</Empty> : <Empty action={attach}>Nothing attached</Empty>) : (
        <>
          {attach && <div className="mb-2 flex justify-end px-2">{attach}</div>}
          <ul className="tabular-nums">
            {rows.map((b) => (
              <li key={b.utxo + b.asset} className="relative flex h-15 items-center gap-3 rounded-xl px-2 transition-colors hover:bg-zinc-800/60 lg:gap-4">
                <AssetArt asset={b.asset} className="size-9 rounded-lg" size={36} />
                <Link href={`/${encodeURIComponent(b.asset_longname ?? b.asset)}`} prefetch={false} className="min-w-0 flex-1 truncate font-medium text-zinc-100"><span aria-hidden className="absolute inset-0" />{b.asset_longname ?? b.asset}</Link>
                <a href={`https://www.xcp.io/tx/${b.utxo.split(':')[0]}`} target="_blank" rel="noopener noreferrer" title={b.utxo} className="relative hidden text-sm text-zinc-500 underline-offset-4 hover:text-zinc-100 hover:underline sm:block">{b.utxo.slice(0, 8)}…</a>
                <span className="text-right text-zinc-100 lg:w-40">{quantity(Number(b.quantity_normalized))}</span>
                {mine && <Detach utxo={b.utxo} onDone={() => void mutate()} />}
              </li>
            ))}
          </ul>
          {more}
        </>
      )}
      <Dialog open={attaching} onOpenChange={setAttaching} title="Attach a token" description="Ties an amount of a token to one coin in your wallet.">
        <Attach address={address} onDone={() => { setAttaching(false); void mutate() }} />
      </Dialog>
    </>
  )
}

/** Calls back a moment after it is sent, once there has been time to read so. */
function useOnceSent(status: string, done: () => void) {
  const finish = useEffectEvent(done)
  useEffect(() => {
    if (status !== 'confirmed') return
    const soon = setTimeout(() => finish(), 2000)
    return () => clearTimeout(soon)
  }, [status])
}

function Detach({ utxo, onDone }: { utxo: string; onDone: () => void }) {
  const { status, error, composeDetach, reset } = useCompose()
  useOnceSent(status, () => { reset(); onDone() })
  const idle = status === 'idle' || status === 'error'
  return <button type="button" disabled={!idle} title={error ?? undefined} onClick={() => composeDetach(utxo)} className={BUTTON}>{status === 'confirmed' ? 'Sent' : status === 'error' ? 'Try again' : idle ? 'Detach' : COMPOSE_STATUS_LABELS[status] ?? 'Working…'}</button>
}

function Attach({ address, onDone }: { address: string; onDone: () => void }) {
  const { status, error, composeAttach, reset } = useCompose()
  const { quantity } = useDisplayPreferences()
  const [asset, setAsset] = useState<{ name: string; label: string } | null>(null)
  const [amount, setAmount] = useState('')
  const [picking, setPicking] = useState(false)
  const { info } = useAssetInfo(asset?.name)
  const { balanceNormalized } = useBalance(address, asset?.name ?? null)
  const typed = toBase(amount, info?.divisible)
  const short = balanceNormalized != null && typed.ok && big(amount).gt(balanceNormalized)
  const ready = asset && typed.ok && typed.raw > 0 && balanceNormalized != null && !short
  const idle = status === 'idle' || status === 'error'
  useOnceSent(status, () => { reset(); onDone() })
  return (
    <div className="p-3">
      <Panel>
        <PanelSection>
          <AmountField
            label="Amount" value={amount} onChange={(v) => setAmount(sanitizeAmountInput(v))} error={asset && amount && !typed.ok ? fieldError(typed.error, asset.label) : null}
            chip={asset ? <AssetChip asset={asset.name} label={asset.label} onClick={() => setPicking(true)} /> : <SelectAssetChip onClick={() => setPicking(true)} />}
            sub={balanceNormalized != null && <button type="button" onClick={() => setAmount(balanceNormalized)} className="ml-auto block transition-colors hover:text-zinc-100">Balance: {quantity(Number(balanceNormalized))}</button>}
          />
        </PanelSection>
        <PanelSection bare className="space-y-2">
          {error && <FormNotice tone="error">{error}</FormNotice>}
          <CTA disabled={!ready || !idle} onClick={() => { if (asset && typed.ok) composeAttach({ asset: asset.name, quantity: typed.base }) }}>
            {status === 'confirmed' ? 'Sent' : !idle ? COMPOSE_STATUS_LABELS[status] ?? 'Working…' : !asset ? 'Select a token' : short ? `Not enough ${asset.label}` : 'Attach'}
          </CTA>
        </PanelSection>
      </Panel>
      <AssetSelect open={picking} onOpenChange={setPicking} source="holdings" onSelect={(name, longname) => { setAsset({ name, label: longname ?? name }); setAmount(''); setPicking(false) }} />
    </div>
  )
}
