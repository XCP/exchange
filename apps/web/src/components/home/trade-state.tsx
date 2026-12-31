'use client'

import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { trackOnce } from '@/lib/analytics'
import type { TradePlan } from '@/lib/trade-plan'

export interface Pick {
  /** The row it came from, so the list can show which one is in the form. */
  key: string
  plan: TradePlan
  /** The list to bring up with it, when it was not picked from one. */
  tab?: 'Orders' | 'Matches' | 'Dispensers'
  /** An offer not in a block yet, so there is nothing to take. */
  waiting?: boolean
  /** What the row is, in words. */
  summary: string
  /** Its price, and what one is worth in money. */
  price?: { number: string; unit: string; money: string; usd?: number | null }
}

export interface Viewed { asset: string; label: string }

/** The asset a pick is about: whichever side of it is not the money. */
export function pickedAsset({ plan }: Pick): Viewed {
  if (plan.kind !== 'swap') return { asset: plan.asset, label: plan.label }
  return plan.give === 'XCP' ? { asset: plan.get, label: plan.getLabel } : { asset: plan.give, label: plan.giveLabel }
}

interface TradeState {
  pick: Pick | null
  /** Counts picks, so choosing the same row twice sets the form up again. */
  version: number
  /** Whether the last pick was to act on, so the form is what to bring up, or to look at. */
  acting: boolean
  /** `among` is the list it was picked from, for stepping through. */
  choose: (pick: Pick, among?: Pick[]) => void
  /** The row that was opened, which stays on show while the form tries the other offers beside it. */
  opened: Pick | null
  /** Puts another offer for the same asset in the form, without leaving the row it came from. */
  use: (pick: Pick) => void
  /** Moves along that list; null at its ends. */
  previous: (() => void) | null
  next: (() => void) | null
  /** Where the pick stands in that list, counting from one. */
  place: { at: number; of: number } | null
  /** The form is no longer about the picked row, but about this asset. A viewer already open stays, on this asset. */
  follow: (asset: Viewed) => void
  /** The asset on show beside the form, or null while nothing has been picked. */
  viewed: Viewed | null
  /** Puts everything back as it was before any row was picked, form included. */
  close: () => void
}

const Context = createContext<TradeState | null>(null)

/** Ties the homepage's lists to its form: picking a row sets the form up, on the same page. */
export function HomeTradeProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ pick: Pick | null; opened: Pick | null; viewed: Viewed | null; among: Pick[]; version: number; acting: boolean }>({ pick: null, opened: null, viewed: null, among: [], version: 0, acting: false })
  const choose = useCallback((pick: Pick, among: Pick[] = []) => setState((s) => ({ pick, opened: pick, viewed: pickedAsset(pick), among, version: s.version + 1, acting: false })), [])
  const use = useCallback((pick: Pick) => {
    trackOnce('trade started')
    setState((s) => ({ ...s, pick, version: s.version + 1, acting: true }))
  }, [])
  const follow = useCallback((viewed: Viewed) => setState((s) => ({
    ...s,
    pick: null,
    ...(s.viewed && s.viewed.asset !== viewed.asset ? { viewed, opened: null, among: [] } : {}),
  })), [])
  const close = useCallback(() => setState((s) => ({ pick: null, opened: null, viewed: null, among: [], version: s.version + 1, acting: false })), [])
  const value = useMemo(() => {
    const { pick, opened, viewed, among, version, acting } = state
    const at = among.findIndex((p) => p.key === opened?.key)
    const step = (by: number) => {
      const to = at < 0 ? undefined : among[at + by]
      return to ? () => choose(to, among) : null
    }
    return { pick, opened, viewed, version, acting, choose, use, follow, close, previous: step(-1), next: step(1), place: at < 0 ? null : { at: at + 1, of: among.length } }
  }, [state, choose, use, follow, close])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/** Null anywhere there is no form on the page to set up; rows are plain links there. */
export function useHomeTrade(): TradeState | null {
  return useContext(Context)
}

/** Lets a plain click set up the form, while a new-tab click still opens the link. */
export function plainClick(e: React.MouseEvent): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
}
