'use client'

import { Popover as P } from 'radix-ui'
import type { ReactNode } from 'react'

/**
 * A small anchored panel — the settings gear beside a form's tab row.
 *
 * Radix handles the outside-click, Escape, focus return and collision
 * flipping that the hand-rolled dropdowns on this site each re-implement.
 */
export function Popover({
  trigger,
  children,
  align = 'end',
  className = 'w-[23rem]',
}: {
  trigger: ReactNode
  children: ReactNode
  align?: 'start' | 'center' | 'end'
  className?: string
}) {
  return (
    <P.Root>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content
          align={align}
          sideOffset={8}
          collisionPadding={12}
          className={`z-50 max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-3xl bg-zinc-900 p-5 text-zinc-100 shadow-2xl shadow-black/60 ring-1 ring-zinc-700/70 focus:outline-none ${className}`}
        >
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  )
}
