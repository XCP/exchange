import type { AssetTrade } from '@/lib/hooks/useAssetTrades'

export interface Sale { key: string; time: number; usd: number; price: number; quote: string }

/** Trades with a dollar value, oldest first, each at the rate of its own day. Other currencies have no such rate. */
export function salesInDollars(trades: AssetTrade[], days: { day: string; xcp: number; btc: number }[]): Sale[] {
  const rates = new Map(days.map((d) => [d.day, d]))
  return trades.flatMap((t) => {
    const rate = rates.get(new Date(t.block_time * 1000).toISOString().slice(0, 10))
    const each = t.quote_asset === 'XCP' ? rate?.xcp : t.quote_asset === 'BTC' ? rate?.btc : null
    if (!each || !(t.price > 0)) return []
    return [{ key: `${t.kind}:${t.id}`, time: t.block_time, usd: t.price * each, price: t.price, quote: t.quote_asset }]
  }).sort((a, b) => a.time - b.time)
}
