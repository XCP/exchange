'use client'

import { RiSettings3Line } from 'react-icons/ri'
import { Popover } from '@/components/ui/popover'
import { useId, useState, type ReactNode } from 'react'
import { parseAmountDraft } from '@xcp/wallet-sdk/amounts'

/** Complete drafts survive every keystroke; invalid text cannot leave the
 * previous valid fee/expiry in force behind the field. */
export function SettingInput({ value, onChange, label, min, max, integer = false, placeholder, unit, preset = false }: {
  value: number; onChange: (value: number) => void; label: string
  min: number; max: number; integer?: boolean; placeholder?: string
  /** What the number is in, after it. */
  unit?: string
  /** One of the buttons beside it already says this value, so the box waits empty. */
  preset?: boolean
}) {
  const id = useId()
  const text = (v: number) => Number.isFinite(v) ? (placeholder && v === 0 ? '' : String(v)) : ''
  const [draft, setDraft] = useState({ value, text: text(value) })
  if (!Object.is(draft.value, value)) setDraft({ value, text: text(value) })
  const invalid = !Number.isFinite(value)
  const [focused, setFocused] = useState(false)
  const waiting = preset && !focused
  const change = (next: string) => {
    const parsed = parseAmountDraft(next, { decimals: integer ? 0 : 8 })
    const amount = parsed.status === 'valid' ? Number(parsed.canonical) : NaN
    const accepted = amount >= min && amount <= max ? amount : NaN
    setDraft({ value: accepted, text: next })
    onChange(accepted)
  }
  return <span className="w-24 shrink-0">
    <span className={`flex h-10 items-center rounded-xl px-3 transition-colors ${waiting ? 'bg-zinc-800/50' : invalid ? 'bg-amber-400/15' : 'bg-zinc-800 ring-1 ring-inset ring-zinc-500'}`}>
      <input id={id} type="text" inputMode={integer ? 'numeric' : 'decimal'} aria-label={label} autoComplete="off"
        value={waiting ? '' : draft.text} placeholder={focused ? placeholder ?? '' : 'Other'} aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(event) => change(event.target.value)}
        onPaste={(event) => {
          event.preventDefault()
          const start = event.currentTarget.selectionStart ?? draft.text.length
          const end = event.currentTarget.selectionEnd ?? start
          change(draft.text.slice(0, start) + event.clipboardData.getData('text') + draft.text.slice(end))
        }}
        onDrop={(event) => { event.preventDefault(); change(event.dataTransfer.getData('text/plain')) }}
        className="min-w-0 flex-1 bg-transparent tabular-nums text-zinc-50 placeholder:text-zinc-400 focus:outline-none" />
      {unit && !waiting && <span className="pl-1 text-sm text-zinc-400">{unit}</span>}
    </span>
    {invalid && <span id={`${id}-error`} role="alert" className="sr-only">
      Enter {integer ? 'a whole number' : 'a decimal using a period'} from {min} to {max}.
    </span>}
  </span>
}

/** One setting: its name and what it comes to, the choices in a row, and what it means. */
function Setting({ name, now, children, note }: { name: string; now?: ReactNode; children: ReactNode; note: ReactNode }) {
  return (
    <div role="group" aria-label={name}>
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-zinc-50">{name}</span>
        <span className="text-sm tabular-nums text-zinc-300">{now}</span>
      </p>
      <div className="mt-2.5 flex gap-1.5">{children}</div>
      <p className="mt-2 text-pretty text-sm text-zinc-400">{note}</p>
    </div>
  )
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={`h-10 flex-1 whitespace-nowrap rounded-xl px-1.5 text-[15px] font-medium transition-colors ${active ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'}`}>
      {children}
    </button>
  )
}

/** Put right under the choices when what was typed cannot be used. */
const between = (min: number, max: number, unit: string) => <span className="text-amber-400">Enter a number from {min} to {max.toLocaleString('en-US')}{unit}.</span>

/**
 * The gear beside every form's tab row.
 *
 * Each surface passes the settings it actually has — there is no gear
 * without controls behind it, and no surface with real controls hidden
 * somewhere else. The affordance means the same thing on all four pages.
 */
export function FormSettings({ children }: { children: React.ReactNode }) {
  return (
    <Popover
      trigger={
        <button
          type="button"
          aria-label="Settings"
          className="flex size-10 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-50 data-[state=open]:bg-zinc-800 data-[state=open]:text-zinc-50"
        >
          <RiSettings3Line className="text-lg" />
        </button>
      }
    >
      <div className="space-y-6">{children}</div>
    </Popover>
  )
}

/**
 * Max slippage — only meaningful where a quote can move under you.
 *
 * Auto is the default because a fixed tolerance is wrong in both directions:
 * 1% abandons a legitimately large trade whose own impact exceeds it, and is
 * needlessly loose on a tiny one. The widget derives the figure from the
 * quote it is showing and reports it back here; see `neededSlippage`.
 */
export function SlippageSetting({
  value,
  onChange,
  auto,
  onAutoChange,
  effective,
}: {
  /** The manual figure. Only in force when `auto` is off. */
  value: number
  onChange: (v: number) => void
  auto: boolean
  onAutoChange: (v: boolean) => void
  /** What is actually being applied right now, auto or not. */
  effective: number
}) {
  return (
    <Setting
      name="Slippage"
      now={auto ? `${effective}% now` : undefined}
      note={!auto && !Number.isFinite(value) ? between(0.01, 50, '%') : auto
        ? 'How far the price may move before your trade goes in. Auto sets it from the size of the trade.'
        : 'If the price moves further than this before your trade goes in, it waits as an open order instead.'}
    >
      <Choice active={auto} onClick={() => onAutoChange(true)}>Auto</Choice>
      {[0.5, 1, 3].map((s) => (
        <Choice key={s} active={!auto && value === s} onClick={() => { onChange(s); onAutoChange(false) }}>{s}%</Choice>
      ))}
      <SettingInput label="Max slippage" unit="%" min={0.01} max={50} value={value} preset={auto || [0.5, 1, 3].includes(value)}
        onChange={(next) => {
          onChange(next)
          onAutoChange(false)
        }}
      />
    </Setting>
  )
}

/**
 * Max slippage for a pool deposit or withdrawal.
 *
 * Separate from SlippageSetting because it has no Auto: Auto there is derived
 * from a swap's own price impact, and a deposit has no price impact to read —
 * it is exposed to the reserves moving between compose and confirm, which is
 * a wait, not a size. Offering an "Auto" that could only ever be a constant
 * would be a control pretending to compute something.
 */
export function PoolSlippageSetting({
  value,
  onChange,
}: {
  value: number
  onChange: (v: number) => void
}) {
  return (
    <Setting
      name="Slippage"
      note={!Number.isFinite(value) ? between(0.01, 50, '%') : 'If the pool moves further than this before yours goes in, nothing happens and you keep your tokens.'}
    >
      {[0.5, 1, 2.5].map((s) => (
        <Choice key={s} active={value === s} onClick={() => onChange(s)}>{s}%</Choice>
      ))}
      <SettingInput label="Max slippage" unit="%" min={0.01} max={50} value={value} preset={[0.5, 1, 2.5].includes(value)} onChange={onChange} />
    </Setting>
  )
}

/**
 * How long an unfilled order rests before expiring, in blocks.
 *
 * Blocks rather than time because that is what the protocol stores, but the
 * rough duration is shown alongside — nobody thinks in units of 5000 blocks.
 */
export function ExpirationSetting({
  value,
  onChange,
}: {
  value: number
  onChange: (v: number) => void
}) {
  const days = Math.round((value * 10) / 60 / 24)
  const presets = [[144, '1 day'], [1008, '1 week'], [5000, '5 weeks']] as const
  return (
    <Setting
      name="Order stays open"
      now={Number.isFinite(value) && !presets.some(([blocks]) => blocks === value) ? days < 1 ? 'Under a day' : `About ${days} ${days === 1 ? 'day' : 'days'}` : undefined}
      note={!Number.isFinite(value) ? between(1, 8064, ' blocks') : 'Whatever has not traded by then comes back to you. A block is about 10 minutes.'}
    >
      {presets.map(([blocks, label]) => (
        <Choice key={blocks} active={value === blocks} onClick={() => onChange(blocks)}>{label}</Choice>
      ))}
      <SettingInput label="Expiration in blocks" unit="blk" min={1} max={8064} integer value={value} preset={presets.some(([blocks]) => blocks === value)} onChange={onChange} />
    </Setting>
  )
}

/**
 * Miner fee rate. Matters most on the dispenser surfaces, where two buyers
 * racing for the same lot are settled by whose transaction confirms first.
 */
export function FeeRateSetting({
  value,
  onChange,
  suggested,
  hint,
}: {
  /** 0 means "use the network rate at compose time". */
  value: number
  onChange: (v: number) => void
  suggested: number | null
  /**
   * What a higher fee actually buys HERE. Left generic by default: the
   * dispenser wording ("goes to whoever confirms first") was hardcoded and so
   * appeared on /swap, /limit and the liquidity gear, describing a race none
   * of them run.
   */
  hint?: string
}) {
  const fast = suggested == null ? null : Math.round(suggested * 200) / 100
  return (
    <Setting
      name="Bitcoin network fee"
      now={Number.isFinite(value) && (value || suggested) ? `${value || suggested} sat/vB` : undefined}
      note={!Number.isFinite(value) ? between(0, 10_000, ' sat/vB') : hint ?? 'Goes to Bitcoin miners, not to us. Paying more gets you into a block sooner.'}
    >
      <Choice active={value === 0} onClick={() => onChange(0)}>Auto</Choice>
      {fast != null && <Choice active={value === fast} onClick={() => onChange(fast)}>Faster</Choice>}
      <SettingInput label="Fee rate in sat/vB" min={0} max={10_000} value={value} preset={value === 0 || value === fast} onChange={onChange} placeholder="0" />
    </Setting>
  )
}
