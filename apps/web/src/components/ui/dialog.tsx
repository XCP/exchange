'use client'

import { Dialog as D } from 'radix-ui'
import type { ReactNode } from 'react'

/**
 * The site's one modal shape: a centered panel under a dimmed backdrop.
 *
 * Radix supplies what the hand-rolled modals lacked — focus trapping,
 * Escape, scroll lock, focus return to the trigger, and the aria wiring.
 * Content unmounts on close, so per-open state (an asset search box) resets
 * for free rather than needing to be cleared by hand.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className = 'max-w-sm',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** Screen-reader context when the panel's purpose isn't obvious from its title. */
  description?: string
  children: ReactNode
  className?: string
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/75" />
        <D.Content
          className={`fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] ${className} -translate-x-1/2 overflow-hidden rounded-3xl bg-zinc-900 text-zinc-100 focus:outline-none`}
        >
          <div className="flex items-center justify-between px-5 pb-1 pt-4">
            <D.Title className="text-lg font-semibold tracking-[-0.01em] text-zinc-50">
              {title}
            </D.Title>
            <D.Close
              aria-label="Close"
              className="-mr-2 flex size-11 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-50"
            >
              <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M3.5 3.5l9 9m0-9l-9 9" /></svg>
            </D.Close>
          </div>
          {description ? (
            <D.Description className="sr-only">{description}</D.Description>
          ) : (
            // Radix warns when Content has no description; opt out explicitly
            // rather than shipping a hidden paragraph that says nothing.
            <D.Description asChild>
              <span className="sr-only">{title}</span>
            </D.Description>
          )}
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
