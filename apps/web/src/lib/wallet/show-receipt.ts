import { createContext } from 'react'
import type { Trade } from '@/lib/receipt'

export interface Sent { txid: string; trade: Trade; /** When it went out, in seconds. */ at: number }

/** Given by whatever can show the receipt for a trade sent from inside it. */
export const ShowReceipt = createContext<((sent: Sent) => void) | null>(null)
