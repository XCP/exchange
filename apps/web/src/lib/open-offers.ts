import type { LatestDispense, LatestDispenser } from '@/lib/hooks/useDispensersLatest'
import type { LatestOrder } from '@/lib/hooks/useLatestOrders'
import type { FeedRow } from '@/lib/live-feed'
import type { MarketTrade } from '@/types/trading'
import { repeatTrade, takeOrder } from '@/lib/trade-plan'

/** Less than this share left is a rounding crumb nobody can usefully take. */
const CRUMB = 0.01

/** What is left of an offer, in words. */
function progress(left: number, total: number, done: string): string {
  const share = Math.floor((1 - left / total) * 100)
  return share >= 1 ? `${share}% ${done}` : 'Open'
}

/**
 * Orders someone could still fill: open, not run out, and with more than a crumb left. Those paid
 * in bitcoin are left out, since bitcoin trades through dispensers here and nothing on the site fills them.
 */
export function openOrders(orders: LatestOrder[], height: number | null): FeedRow[] {
  return orders
    .filter((o) => o.status === 'open' && o.base_asset !== 'BTC' && o.quote_asset !== 'BTC' && (height == null || o.expire_index == null || o.expire_index > height) && o.remaining > o.amount * CRUMB)
    .map((o) => {
      const buying = /^(buy|bid)$/i.test(o.side)
      const trade = takeOrder({
        side: buying ? 'buy' : 'sell', asset: o.base_asset, label: o.base_asset_longname ?? undefined,
        quote: o.quote_asset, quoteLabel: o.quote_asset_longname ?? undefined,
        amount: buying ? o.get_quantity : o.give_quantity, total: buying ? o.give_quantity : o.get_quantity,
      }, o.remaining)
      return {
        key: o.tx_hash, kind: 'order', txHash: o.tx_hash, pending: false, offer: true, source: o.source, timestamp: o.block_time,
        verb: buying ? 'Buy' : 'Sell', tone: buying ? 'buy' : 'sell',
        asset: o.base_asset, label: o.base_asset_longname ?? o.base_asset, amount: o.remaining,
        paid: { amount: o.price * o.remaining, asset: o.quote_asset_longname ?? o.quote_asset },
        state: progress(o.remaining, o.amount, 'filled'), trade,
      }
    })
}

const ENDED: Record<string, string> = { filled: 'Filled', cancelled: 'Cancelled', expired: 'Expired' }

/** Orders that are over, however they ended. Only a filled one says what the asset traded at, so only that can be repeated. */
export function pastOrders(orders: LatestOrder[]): FeedRow[] {
  return orders.filter((o) => o.status in ENDED).map((o) => {
    const side = /^(buy|bid)$/i.test(o.side) ? 'buy' : 'sell'
    const label = o.base_asset_longname ?? o.base_asset
    return {
      key: `past:${o.tx_hash}`, kind: 'order', txHash: o.tx_hash, pending: false, offer: false, source: o.source, timestamp: o.block_time,
      verb: side === 'buy' ? 'Buy' : 'Sell', tone: side, asset: o.base_asset, label, amount: o.amount,
      paid: { amount: o.price * o.amount, asset: o.quote_asset_longname ?? o.quote_asset },
      state: ENDED[o.status], href: `/${encodeURIComponent(label)}`,
      trade: o.status === 'filled' ? repeatTrade({ side, asset: o.base_asset, label, quote: o.quote_asset, quoteLabel: o.quote_asset_longname ?? undefined }) : undefined,
    }
  })
}

/** Every order in the order given, open ones among them, for reading straight through a history. */
export function everyOrder(orders: LatestOrder[], height: number | null): FeedRow[] {
  return orders.flatMap((o) => {
    const [row] = o.status in ENDED ? pastOrders([o]) : openOrders([o], height)
    return row ? [{ ...row, key: `all:${o.tx_hash}` }] : []
  })
}

/** Trades on the book and in pools, across every market. */
export function marketTrades(trades: MarketTrade[]): FeedRow[] {
  return trades.map((t) => {
    const label = t.base_asset_longname ?? t.base_asset
    const quote = t.quote_asset_longname ?? t.quote_asset
    return {
      key: `trade:${t.id}`, kind: 'match', txHash: t.tx_hash, pending: false, offer: false, state: 'Completed', source: t.taker, timestamp: t.block_time,
      verb: t.side === 'buy' ? 'Buy' : 'Sell', tone: t.side, asset: t.base_asset, label, amount: t.amount,
      paid: { amount: t.price * t.amount, asset: quote },
      trade: repeatTrade({ side: t.side, asset: t.base_asset, label, quote: t.quote_asset, quoteLabel: quote }),
    }
  })
}

/** Dispensers with something still in them. */
export function openDispensers(dispensers: LatestDispenser[]): FeedRow[] {
  return dispensers.filter((d) => d.give_remaining > 0).map((d) => {
    const label = d.asset_longname ?? d.asset
    return {
      key: d.tx_hash, kind: 'dispenser', txHash: d.tx_hash, pending: false, offer: true, source: d.source, timestamp: d.block_time,
      verb: 'Sell', tone: 'sell', asset: d.asset, label, amount: d.give_remaining,
      paid: { amount: d.price * d.give_remaining, asset: 'BTC' },
      state: progress(d.give_remaining, d.escrow_quantity, 'sold'),
      trade: { kind: 'dispenser', asset: d.asset, label, address: d.source },
    }
  })
}

/**
 * Dispenses, one row per payment. An address running several dispensers pays
 * out of all of them at once, and the split of that payment between assets is
 * ours, not a price anyone agreed to, so a mixed payment shows only its total.
 */
export function dispensePayments(dispenses: LatestDispense[]): FeedRow[] {
  const payments = new Map<string, LatestDispense[]>()
  for (const d of dispenses) payments.set(d.tx_hash, [...(payments.get(d.tx_hash) ?? []), d])
  return [...payments.values()].map((parts) => {
    const first = parts.find((d) => d.asset === 'XCP') ?? parts[0]
    const label = first.asset_longname ?? first.asset
    const others = new Set(parts.map((d) => d.asset)).size - 1
    return {
      key: first.tx_hash, kind: 'dispense', txHash: first.tx_hash, pending: false, offer: false, source: first.destination, timestamp: first.block_time,
      verb: 'Buy', tone: 'buy', asset: first.asset, label: others > 0 ? `${label} + ${others} more` : label,
      amount: others > 0 ? null : parts.reduce((sum, d) => sum + d.dispense_quantity, 0),
      // Asked about one asset, the server leaves out the rest of a mixed payment but still says there was more.
      paid: others === 0 && first.payment_asset_count > 1 ? null : { amount: parts.reduce((sum, d) => sum + d.quote_volume, 0), asset: 'BTC' },
      bundle: others === 0 && first.payment_asset_count > 1 ? first.payment_asset_count : undefined,
      state: 'Filled', href: `/${encodeURIComponent(label)}`,
      trade: { kind: 'buy', asset: first.asset, label },
    }
  })
}
