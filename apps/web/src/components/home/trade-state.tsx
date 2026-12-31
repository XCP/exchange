'use client'

import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { TradePlan } from '@/lib/trade-plan'

export interface Pick {
  /** The row it came from, so the list can show which one is in the form. */
  key: string
  plan: TradePlan
  /** What the row is, in words. */
  summary: string
  /** Its price, and what one is worth in money. */
  price?: { number: string; unit: string; money: string }
}

interface TradeState {
  pick: Pick | null
  /** Counts picks, so choosing the same row twice sets the form up again. */
  version: number
  /** `among` is the list it was picked from, for stepping through. */
  choose: (pick: Pick, among?: Pick[]) => void
  /** Moves along that list; null at its ends. */
  previous: (() => void) | null
  next: (() => void) | null
  clear: () => void
}

const Context = createContext<TradeState | null>(null)

/** Ties the homepage's lists to its form: picking a row sets the form up, on the same page. */
export function HomeTradeProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ pick: Pick | null; among: Pick[]; version: number }>({ pick: null, among: [], version: 0 })
  const choose = useCallback((pick: Pick, among: Pick[] = []) => setState((s) => ({ pick, among, version: s.version + 1 })), [])
  const clear = useCallback(() => setState((s) => ({ ...s, pick: null })), [])
  const value = useMemo(() => {
    const { pick, among, version } = state
    const at = among.findIndex((p) => p.key === pick?.key)
    const step = (by: number) => {
      const to = at < 0 ? undefined : among[at + by]
      return to ? () => choose(to, among) : null
    }
    return { pick, version, choose, clear, previous: step(-1), next: step(1) }
  }, [state, choose, clear])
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
