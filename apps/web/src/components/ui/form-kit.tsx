'use client'

import Image from 'next/image'
import { useId, useState, type ReactNode } from 'react'
import { splitZeros } from '@/lib/read-number'
import { XCP_IMG_BASE } from '@/utils/constants'

/**
 * The shared grammar of the trading forms — a tile per
 * decision, with a big light numeral with its asset on the right.
 *
 * Every piece here exists because all three surfaces (swap, limit,
 * dispense) draw the same shapes; keeping them in one file is what stops
 * the three pages from drifting into three slightly different forms.
 */

/** A form: its tiles, one under the other. The surface behind them belongs to the page. */
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      {children}
    </div>
  )
}

/** One tile of a form, or, `bare`, the messages and button at its foot. */
export function PanelSection({ children, className = '', bare }: { children: ReactNode; className?: string; bare?: boolean }) {
  return <div className={`${bare ? 'pt-1.5' : 'rounded-2xl bg-zinc-800/50 px-5 py-4 ring-inset ring-zinc-600 has-[input:focus]:ring-1'} ${className}`}>{children}</div>
}

/** Digits and a dot with nothing after it. */
const HALF_TYPED = /^\d*\.$/

/**
 * A labelled amount: the label row, the numeral, and the asset on the
 * right. `value` being a node rather than a string lets the read-only
 * sides (a quote, a total) render the same shape without an input.
 */
export function AmountField({
  label,
  meta,
  value,
  onChange,
  onBlur,
  readOnly,
  chip,
  sub,
  placeholder = '0',
  dim,
  error: problem,
  shown,
}: {
  label: string
  /** Right of the label — presets, balance, price hints. */
  meta?: ReactNode
  value: string
  onChange?: (v: string) => void
  /** For settling a typed amount on the nearest one that can be traded. */
  onBlur?: () => void
  readOnly?: boolean
  chip: ReactNode
  /** Under the numeral — the fiat approximation, or a warning. */
  sub?: ReactNode
  placeholder?: string
  /**
   * Drain the colour out of the value because it no longer describes what is
   * on screen — a quote being re-fetched for a different amount. Better than
   * blanking it: the old number stays readable as a reference while it is
   * visibly not the answer yet.
   */
  dim?: boolean
  error?: string | null
  /** How a worked-out value reads until someone goes to change it, when every last decimal is more than fits. */
  shown?: string
}) {
  const id = useId()
  const [focused, setFocused] = useState(false)
  // On the way to a decimal, not a mistake yet.
  const error = focused && HALF_TYPED.test(value) ? null : problem
  const text = !focused && shown && value ? shown : value
  // As large as its own room allows, since a cut-off amount is worse than a smaller one. A digit is about 0.6 of its size wide.
  const long = (text || placeholder || '').length
  const fit = { fontSize: `clamp(1rem, ${(100 / (Math.max(long, 1) * 0.6)).toFixed(2)}cqw, 2.25rem)` }
  // Padding zeros step back here as they do in every list.
  const [before, digits, after] = splitZeros(text)
  return (
    <div>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <label htmlFor={id} className="text-zinc-400">{label}</label>
        {meta}
      </div>
      <div className="flex items-center gap-3">
        {readOnly ? (
          <div className="@container min-w-0 flex-1">
          <span
            className={`block truncate font-medium leading-[3rem] tracking-[-0.03em] tabular-nums ${
              value && value !== '0' ? 'text-zinc-100' : 'text-zinc-600'
            }`}
            style={{
              ...fit,
              opacity: dim ? 0.35 : 1,
              // No fade INTO the dim state: the value stops being true the
              // instant the amount changes, so easing there would be a lie.
              transition: dim ? 'none' : 'opacity 250ms ease-in-out',
            }}
          >
            {value ? <>{before && <span className="text-zinc-500">{before}</span>}{digits}{after && <span className="text-zinc-500">{after}</span>}</> : placeholder}
          </span>
          </div>
        ) : (
          <div className="@container relative min-w-0 flex-1" style={{ opacity: dim ? 0.35 : 1 }}>
            {/* An input can only be one colour, so its padding zeros step back in a copy laid over it, until it is being typed in. */}
            {!focused && text && !error && (
              <span aria-hidden style={fit} className={`pointer-events-none absolute inset-0 truncate font-medium leading-[3rem] tracking-[-0.03em] tabular-nums text-zinc-100`}>
                {before && <span className="text-zinc-500">{before}</span>}{digits}{after && <span className="text-zinc-500">{after}</span>}
              </span>
            )}
          <input
            id={id}
            onFocus={({ currentTarget: field }) => {
              setFocused(true)
              // Forms open filled in, so typing replaces what is there. A click puts its caret down first.
              requestAnimationFrame(() => { if (document.activeElement === field && field.value === text) field.select() })
            }}
            inputMode="decimal"
            type="text"
            value={text}
            autoComplete="off"
            onChange={(e) => onChange?.(e.target.value)}
            onBlur={() => { setFocused(false); onBlur?.() }}
            onPaste={(event) => {
              // Read the clipboard before the single-line input removes CR/LF.
              // The retained draft remains invalid even if the DOM cannot show
              // its line breaks; the field's error explains the rejection.
              event.preventDefault()
              const input = event.currentTarget
              const start = input.selectionStart ?? value.length
              const end = input.selectionEnd ?? start
              onChange?.(value.slice(0, start) + event.clipboardData.getData('text') + value.slice(end))
            }}
            onDrop={(event) => {
              event.preventDefault()
              onChange?.(event.dataTransfer.getData('text/plain'))
            }}
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : undefined}
            placeholder={placeholder}
            style={fit} className={`w-full bg-transparent font-medium leading-[3rem] tracking-[-0.03em] tabular-nums placeholder:text-zinc-600 focus:outline-none ${!focused && text && !error ? 'text-transparent' : 'text-zinc-100'}`}
          />
          </div>
        )}
        <div className="shrink-0">{chip}</div>
      </div>
      {sub != null && <div className="min-h-5 text-sm tabular-nums text-zinc-400">{sub}</div>}
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-amber-400">{error}</p>}
    </div>
  )
}

/** The rounded-full asset pill. A button when it can be changed, plain text when it can't. */
export function AssetChip({
  asset,
  label,
  onClick,
}: {
  asset: string
  label?: string
  onClick?: () => void
}) {
  /**
   * Never a broken image.
   *
   * Two ways it used to break: an empty `asset` (the LP chip before a pool is
   * resolved) requested `/icon/` and 404'd, and plenty of real assets simply
   * have no artwork on the CDN. Both rendered the browser's torn-page glyph,
   * which reads as a bug in the page rather than as a token without a picture.
   *
   * The fallback is a monogram in the chip's own palette, so a missing icon
   * looks deliberate.
   */
  const [broken, setBroken] = useState(false)
  const icon =
    asset && !broken ? (
      <Image
        src={`${XCP_IMG_BASE}/icon/${asset}`}
        alt=""
        width={20}
        height={20}
        className="size-5 rounded-full object-cover"
        sizes="20px"
        unoptimized
        onError={() => setBroken(true)}
      />
    ) : (
      <span
        aria-hidden
        className="flex size-5 items-center justify-center rounded-full bg-zinc-700 text-[9px] font-bold text-zinc-300"
      >
        {(label ?? asset ?? '?').slice(0, 2).toUpperCase()}
      </span>
    )

  const inner = (
    <>
      {icon}
      <span className="max-w-[9rem] truncate">{label ?? asset}</span>
      {onClick && <span className="text-zinc-500">▾</span>}
    </>
  )

  const className =
    'flex items-center gap-1.5 rounded-full bg-zinc-700/70 py-2 pl-2 pr-3.5 text-[15px] font-semibold text-zinc-100'

  return onClick ? (
    <button type="button" onClick={onClick} className={`${className} transition-colors hover:bg-zinc-600/70`}>
      {inner}
    </button>
  ) : (
    <span className={className}>{inner}</span>
  )
}

/**
 * The chip for a leg nothing has been picked for yet.
 *
 * Loud on purpose. With one side empty the form can't quote, price or
 * submit, so choosing an asset is the only move available — the same reason
 * Uniswap paints its unselected side in the brand colour and leaves the
 * chosen side a quiet pill. Once something is picked this becomes an
 * ordinary AssetChip and the accent goes back to the submit button.
 */
export function SelectAssetChip({
  onClick,
  label = 'Select',
}: {
  onClick: () => void
  label?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex shrink-0 items-center gap-1 rounded-full bg-zinc-100 py-2 pl-3.5 pr-3 text-[15px] font-semibold text-zinc-950 transition-colors hover:bg-white"
    >
      <span>{label}</span>
      <span className="text-zinc-950/50">▾</span>
    </button>
  )
}

/**
 * The circular direction toggle that straddles the divider between two
 * amount fields. Negative margins pull the sections together so it reads
 * as sitting on the seam rather than in a row of its own.
 */
export function FlipButton({ onClick }: { onClick: () => void }) {
  // A FULL turn per press, not a half. The arrow is a label as much as a
  // control — it says "this is where the value below comes from" — so it has
  // to come to rest pointing down every time. Accumulating whole turns also
  // keeps it spinning the same direction however many times it's pressed,
  // where toggling would unwind backwards on every second press.
  const [flips, setFlips] = useState(0)

  return (
    <div className="relative z-10 -my-[1.375rem] flex justify-center">
      <button
        type="button"
        onClick={() => {
          setFlips((f) => f + 1)
          onClick()
        }}
        aria-label="Flip direction"
        className="flex size-11 items-center justify-center rounded-full border-4 border-[#121215] bg-zinc-800 text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-zinc-100 active:scale-95"
      >
        <span
          className="inline-flex transition-transform duration-300"
          style={{ transform: `rotate(${flips * 360}deg)` }}
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 5v14M19 12l-7 7-7-7" />
          </svg>
        </span>
      </button>
    </div>
  )
}

/**
 * What sits under an amount: what it is worth on the left, what is held or
 * guaranteed on the right. Always one line high, so nothing below moves when
 * either arrives.
 */
export function AmountFoot({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex min-h-5 items-center justify-between gap-3">
      <span className="shrink-0">{left}</span>
      <span className="min-w-0 truncate text-right">{right}</span>
    </div>
  )
}

/**
 * The price in one line, with the small print folded behind it. The line is
 * there before an amount is, so the button under it never moves.
 */
export function PriceLine({ children, aside, details }: { children: ReactNode; aside?: ReactNode; details?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="px-2 pt-1.5 text-sm">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <span className="min-w-0 truncate tabular-nums text-zinc-300">{children}</span>
        <span className="flex shrink-0 items-center gap-2 text-zinc-400">
          {aside}
          {details && (
            <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="-mr-1 flex h-7 items-center gap-1 rounded-full px-2 transition-colors hover:bg-zinc-800 hover:text-zinc-100">
              Details
              <svg viewBox="0 0 24 24" aria-hidden className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
            </button>
          )}
        </span>
      </div>
      {details && open && <dl id={id} className="space-y-1.5 pb-1 pt-1.5">{details}</dl>}
    </div>
  )
}

/**
 * The price of each one, under the two amounts. It is slim, so a price you set
 * takes no more room than one you take. Trading a single one it would only say
 * the amount again, so then it holds the shortcuts alone, at the same height.
 */
export function PriceRow({ value, onChange, unit, placeholder = '0', error: problem, single, chips, hint }: {
  value: string
  onChange: (v: string) => void
  /** What it is priced in. */
  unit: string
  placeholder?: string
  error?: string | null
  /** The price is already in the amount above. */
  single: boolean
  chips?: ReactNode
  /** What the price is judged against, under the row, or in it for a single one. */
  hint?: ReactNode
}) {
  const id = useId()
  const error = HALF_TYPED.test(value) ? null : problem
  // As tall as the row and its line of small print, so one or several makes no difference to what is under it.
  if (single) return <div className="flex h-[4.5rem] items-center px-2 text-sm tabular-nums text-zinc-400"><span className="min-w-0 flex-1 truncate py-1">{hint}</span>{chips && <span className="flex shrink-0 gap-1">{chips}</span>}</div>
  return (
    <div>
      <div className={`flex h-12 items-center gap-2 rounded-2xl bg-zinc-800/50 pl-5 pr-3 ring-inset has-[input:focus]:ring-1 ${error ? 'ring-1 ring-amber-400/60' : 'ring-zinc-600'}`}>
        {(
          <>
            <label htmlFor={id} className="shrink-0 text-zinc-400">Price each</label>
            <input
              id={id}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={value}
              placeholder={placeholder}
              onChange={(e) => onChange(e.target.value)}
              onPaste={(event) => {
                event.preventDefault()
                const input = event.currentTarget
                const start = input.selectionStart ?? value.length
                onChange(value.slice(0, start) + event.clipboardData.getData('text') + value.slice(input.selectionEnd ?? start))
              }}
              onDrop={(event) => { event.preventDefault(); onChange(event.dataTransfer.getData('text/plain')) }}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
              className="min-w-0 flex-1 bg-transparent text-right text-lg font-medium tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
            <span className="max-w-24 shrink-0 truncate font-medium text-zinc-300">{unit}</span>
          </>
        )}
        {chips && <div className="flex shrink-0 items-center gap-1">{chips}</div>}
      </div>
      {error
        ? <p id={`${id}-error`} role="alert" className="min-h-6 px-2 pt-1 text-sm text-amber-400">{error}</p>
        : <div className="min-h-6 px-2 pt-1 text-sm tabular-nums text-zinc-400">{hint}</div>}
    </div>
  )
}

/** One line of the small print. */
export function DetailRow({ label, children, tone, title }: { label: string; children: ReactNode; tone?: 'warn' | 'danger'; title?: string }) {
  return (
    <div className="flex justify-between gap-2" title={title}>
      <dt className="text-zinc-400">{label}</dt>
      <dd className={`text-right tabular-nums ${tone === 'danger' ? 'text-red-400' : tone === 'warn' ? 'text-amber-400' : 'text-zinc-100'}`}>{children}</dd>
    </div>
  )
}

/** The full-width action at the foot of every form. */
export function CTA({
  children,
  onClick,
  disabled,
  tone = 'primary',
}: {
  children: ReactNode
  onClick?: () => void
  disabled?: boolean
  /**
   * 'muted' keeps the button live but drops it out of the accent colour, for
   * when something else on the card is the actual next step — an unpicked
   * asset chip. Two saturated greens would give a visitor two answers to
   * "what do I do here", and only one of them is right.
   */
  /** 'plain' is for steps that are neither buying nor selling, connecting first among them. */
  tone?: 'primary' | 'sell' | 'muted' | 'plain'
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-full rounded-2xl py-4 text-[17px] font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-400 ${
        tone === 'sell'
          ? 'bg-red-500 text-white hover:bg-red-400'
          : tone === 'muted'
            ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
          : tone === 'plain'
            ? 'bg-zinc-100 text-zinc-950 hover:bg-white'
            : 'bg-green-500 text-zinc-950 hover:bg-green-400'
      }`}
    >
      {children}
    </button>
  )
}

/** Small square-ish chips used for presets (Market, −1%, 25%, …). */
export function MiniChip({
  children,
  onClick,
  active,
  className = '',
}: {
  children: ReactNode
  onClick: () => void
  active?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${className} h-7 rounded-full px-2.5 text-sm font-medium transition-colors ${
        active ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-700/60 text-zinc-300 hover:bg-zinc-600/70 hover:text-zinc-50'
      }`}
    >
      {children}
    </button>
  )
}

/** Share-of-balance shortcuts. 100 reads as "Max" — nobody says "100%". */
export const BALANCE_PRESETS = [25, 50, 75, 100] as const

/**
 * The quick-fill row that sits on an amount field's label line.
 *
 * Only the labels and the "100 is Max" rule are shared. The arithmetic
 * deliberately is not: on the swap form a percentage is a share of the
 * balance, while on a limit BUY it is a share of the balance divided by the
 * price, because the balance being spent is the quote and the field being
 * filled is the base. Folding those into one helper would need a flag that
 * changes what the number means.
 *
 * Callers render this only when there is something to take a share of — no
 * wallet, an unknown divisibility or a zero balance and the row is absent
 * rather than offering buttons that do nothing.
 */
export function BalancePresets({ onPick }: { onPick: (pct: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      {BALANCE_PRESETS.map((p) => (
        <MiniChip key={p} onClick={() => onPick(p)}>
          {p === 100 ? 'Max' : `${p}%`}
        </MiniChip>
      ))}
    </div>
  )
}
