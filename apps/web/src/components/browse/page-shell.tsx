import type { ReactNode } from 'react'

/** The frame every page but the first shares: what it is, then a wide column and a narrow one. */
export function PageShell({ title, lead, action, aside, filter = false, children }: { title: string; lead?: ReactNode; /** The one thing to do here, if there is one. */ action?: ReactNode; aside?: ReactNode; /** Whether what is beside the list narrows it, and so belongs above it on a phone. */ filter?: boolean; children: ReactNode }) {
  return (
    <main className="mx-auto min-h-dvh max-w-7xl px-4 pb-24 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 px-2 pb-6 pt-8 sm:pt-12">
        <div>
          <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-50 sm:text-5xl">{title}</h1>
          {lead && <p className="mt-3 max-w-2xl text-pretty text-lg tabular-nums text-zinc-400">{lead}</p>}
        </div>
        {action}
      </header>
      {aside ? (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="min-w-0 space-y-4">{children}</div>
          <aside className={`min-w-0 space-y-4 ${filter ? 'max-xl:order-first xl:[@media(min-height:54rem)]:sticky xl:top-20' : ''}`}>{aside}</aside>
        </div>
      ) : children}
    </main>
  )
}

/** The page's main button. White, as in the header; green and red are kept for buying and selling. */
export const MAIN_BUTTON = 'flex h-12 items-center justify-center rounded-full bg-zinc-100 px-6 font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60'
export const QUIET_BUTTON = 'flex h-11 items-center justify-center rounded-full bg-zinc-800 px-5 font-semibold text-zinc-100 transition-colors hover:bg-zinc-700'

/** A row of choices where exactly one is on. */
export function Choices<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} data-choices className="flex shrink-0 rounded-full bg-zinc-950/60 p-1">
      {options.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={`h-9 whitespace-nowrap rounded-full px-3.5 font-medium transition-colors ${value === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-100'}`}>{name}</button>
      ))}
    </div>
  )
}

/** The choices above a list, scrolling sideways on a phone rather than stacking. */
export function Controls({ children }: { children: ReactNode }) {
  return <div className="-mx-3 mt-2 flex items-center justify-between gap-3 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-2">{children}</div>
}

/** A figure with its name, for the summaries beside a list. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-zinc-400">{label}</dt>
      <dd className="text-right font-medium tabular-nums text-zinc-100">{children}</dd>
    </div>
  )
}
