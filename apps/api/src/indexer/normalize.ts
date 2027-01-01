import { OrderMatch, Order, CounterpartyDispenser } from "../lib/counterparty";
import { determineBaseQuote, makePairString } from "../lib/pairs";

// Trades

export interface NormalizedTrade {
  match_id: string;
  pair: string;
  base_asset: string;
  quote_asset: string;
  block_index: number;
  block_time: number;
  price: number;
  amount: number;
  volume: number;
  side: "buy" | "sell";
  maker: string;
  taker: string;
  tx0_hash: string;
  tx1_hash: string;
  source_type: "order" | "pool";
  lp_asset: string | null;
  order_tx_hash: string | null;
}

/**
 * What a fill is worth, from the two quantities that changed hands.
 *
 * Volume is the quote quantity itself. Working it out again from a rounded
 * price loses it: 1,000,000 units for 0.004 BTC is 0.000000004 BTC each, which
 * is nothing at eight decimals. The unit price keeps the 15 significant digits
 * a double holds exactly, because prices below one satoshi are real here.
 */
function fillValue(baseQty: number, quoteQty: number): { price: number; amount: number; volume: number } {
  return {
    price: baseQty > 0 ? parseFloat((quoteQty / baseQty).toPrecision(15)) : 0,
    amount: parseFloat(baseQty.toFixed(8)),
    volume: parseFloat(quoteQty.toFixed(8)),
  };
}

export function normalizeOrderMatch(match: OrderMatch): NormalizedTrade {
  const { base, quote } = determineBaseQuote(
    match.forward_asset,
    match.backward_asset
  );
  const pair = makePairString(base, quote);

  const forwardQty = parseFloat(match.forward_quantity_normalized);
  const backwardQty = parseFloat(match.backward_quantity_normalized);

  // tx0 gives base and tx1 gives quote on a buy; the other way round on a sell.
  const side = match.forward_asset === base ? "buy" : "sell";
  const { price, amount, volume } = side === "buy"
    ? fillValue(forwardQty, backwardQty)
    : fillValue(backwardQty, forwardQty);

  return {
    match_id: match.id,
    pair,
    base_asset: base,
    quote_asset: quote,
    block_index: match.block_index,
    block_time: match.block_time,
    price,
    amount,
    volume,
    side,
    maker: match.tx0_address,
    taker: match.tx1_address,
    tx0_hash: match.tx0_hash,
    tx1_hash: match.tx1_hash,
    source_type: "order",
    lp_asset: null,
    order_tx_hash: null,
  };
}

export interface PoolTradeInput {
  event_index: number;
  tx_hash: string;
  order_tx_hash: string | null;
  source: string;
  lp_asset: string;
  forward_asset: string;
  backward_asset: string;
  forward_quantity_normalized: string;
  backward_quantity_normalized: string;
  block_index: number;
  block_time: number;
}

export function normalizePoolMatch(match: PoolTradeInput): NormalizedTrade {
  const { base, quote } = determineBaseQuote(
    match.forward_asset,
    match.backward_asset
  );
  const pair = makePairString(base, quote);

  const forwardQty = parseFloat(match.forward_quantity_normalized);
  const backwardQty = parseFloat(match.backward_quantity_normalized);

  const side = match.forward_asset === base ? "buy" : "sell";
  const { price, amount, volume } = side === "buy"
    ? fillValue(forwardQty, backwardQty)
    : fillValue(backwardQty, forwardQty);

  return {
    match_id: `pool:${match.event_index}`,
    pair,
    base_asset: base,
    quote_asset: quote,
    block_index: match.block_index,
    block_time: match.block_time,
    price,
    amount,
    volume,
    side,
    maker: match.source,
    taker: match.source,
    tx0_hash: match.tx_hash,
    tx1_hash: match.order_tx_hash ?? match.tx_hash,
    source_type: "pool",
    lp_asset: match.lp_asset,
    order_tx_hash: match.order_tx_hash,
  };
}

// Orders

export interface NormalizedOrder {
  tx_hash: string;
  tx_index: number;
  pair: string;
  base_asset: string;
  quote_asset: string;
  source: string;
  side: "bid" | "ask";
  price: number;
  amount: number;
  give_quantity: number;
  get_quantity: number;
  give_remaining: number;
  get_remaining: number;
  remaining: number;
  expiration: number;
  expire_index: number | null;
  block_index: number;
  block_time: number;
}

export function normalizeOrder(order: Order): NormalizedOrder {
  const { base, quote } = determineBaseQuote(order.give_asset, order.get_asset);
  const pair = makePairString(base, quote);

  // Use original quantities for amount/price (immutable initial order size).
  // Fall back to remaining when originals aren't available (e.g. OPEN_ORDER events
  // where remaining == initial).
  const giveQty = order.give_quantity_normalized
    ? parseFloat(order.give_quantity_normalized)
    : parseFloat(order.give_remaining_normalized);
  const getQty = order.get_quantity_normalized
    ? parseFloat(order.get_quantity_normalized)
    : parseFloat(order.get_remaining_normalized);
  const giveRemaining = parseFloat(order.give_remaining_normalized);
  const getRemaining = parseFloat(order.get_remaining_normalized);

  if (
    !Number.isFinite(giveQty) ||
    !Number.isFinite(getQty) ||
    !Number.isFinite(giveRemaining) ||
    !Number.isFinite(getRemaining) ||
    giveQty <= 0 ||
    getQty <= 0
  ) {
    throw new Error(`Invalid order quantities for ${order.tx_hash}`);
  }

  let price: number;
  let amount: number;
  let side: "bid" | "ask";

  if (order.give_asset === quote) {
    // Giving quote to get base: bid.
    side = "bid";
    amount = getQty;
    price = getQty > 0 ? giveQty / getQty : 0;
  } else {
    // Giving base to get quote: ask.
    side = "ask";
    amount = giveQty;
    price = giveQty > 0 ? getQty / giveQty : 0;
  }

  const remaining = Math.max(0, side === "bid" ? getRemaining : giveRemaining);
  const expireIndex =
    Number.isFinite(order.expire_index)
      ? order.expire_index
      : order.expiration > 0
        ? order.block_index + order.expiration
        : null;

  return {
    tx_hash: order.tx_hash,
    tx_index: order.tx_index,
    pair,
    base_asset: base,
    quote_asset: quote,
    source: order.source,
    side,
    price,
    amount,
    give_quantity: giveQty,
    get_quantity: getQty,
    give_remaining: giveRemaining,
    get_remaining: getRemaining,
    remaining,
    expiration: order.expiration,
    expire_index: expireIndex,
    block_index: order.block_index,
    block_time: order.block_time,
  };
}

// Dispensers

export interface NormalizedDispenser {
  tx_hash: string;
  tx_index: number;
  asset: string;
  source: string;
  give_quantity: number;
  escrow_quantity: number;
  give_remaining: number;
  satoshi_price: number;
  price: number;
  dispense_count: number;
  status: number;
  block_index: number;
  block_time: number;
  oracle_address: string | null;
}

/**
 * Returns null for oracle dispensers (floating price, not useful for index).
 * Price is per-unit BTC. Uses the API's price_normalized when available
 * (dispenser endpoint), falls back to satoshirate_normalized / give_quantity_normalized
 * (block events, which don't include price_normalized).
 */
export function normalizeDispenser(d: CounterpartyDispenser): NormalizedDispenser | null {
  if (d.oracle_address != null && d.oracle_address !== "") return null;

  const giveQty = parseFloat(d.give_quantity_normalized);

  // price_normalized is per-unit BTC from the /dispensers endpoint.
  // Block events lack this field; compute from satoshirate_normalized / give_quantity.
  const apiPrice = parseFloat(d.price_normalized);
  const price = apiPrice > 0
    ? apiPrice
    : (giveQty > 0 ? parseFloat(d.satoshirate_normalized) / giveQty : 0);

  return {
    tx_hash: d.tx_hash,
    tx_index: d.tx_index,
    asset: d.asset,
    source: d.source,
    give_quantity: giveQty,
    escrow_quantity: parseFloat(d.escrow_quantity_normalized),
    give_remaining: parseFloat(d.give_remaining_normalized),
    satoshi_price: d.satoshirate,
    price,
    dispense_count: d.dispense_count,
    status: d.status,
    block_index: d.block_index,
    block_time: d.block_time,
    oracle_address: null,
  };
}

// Dispenses

/**
 * Legacy raw payment/quantity field retained for audit. This is NOT the
 * execution price of an asset in a bundle; use dispense-accounting.ts.
 */
export function normalizeDispensePrice(dispenseQty: number, btcAmount: number): number {
  return dispenseQty > 0 ? parseFloat((btcAmount / dispenseQty).toFixed(8)) : 0;
}

// SQL Builders

export function buildOrderUpsertStmt(
  db: D1Database,
  o: NormalizedOrder,
  now: number
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO orders
       (tx_hash, tx_index, pair, base_asset, quote_asset, source, side,
        price, amount, give_quantity, get_quantity, give_remaining, get_remaining, remaining,
        expiration, expire_index, block_index, block_time,
        status, first_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
       ON CONFLICT (tx_hash) DO UPDATE SET
         give_remaining = excluded.give_remaining,
         get_remaining = excluded.get_remaining,
         remaining = excluded.remaining,
         status = 'open',
         closed_at = NULL`
    )
    .bind(
      o.tx_hash, o.tx_index, o.pair, o.base_asset, o.quote_asset,
      o.source, o.side, o.price, o.amount, o.give_quantity, o.get_quantity,
      o.give_remaining, o.get_remaining, o.remaining,
      o.expiration, o.expire_index,
      o.block_index, o.block_time, now
    );
}

export function buildDispenserUpsertStmt(
  db: D1Database,
  d: NormalizedDispenser,
  now: number
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO dispensers
       (tx_hash, tx_index, asset, source, give_quantity, escrow_quantity,
        give_remaining, satoshi_price, price, dispense_count, status,
        block_index, block_time, oracle_address, first_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tx_hash) DO UPDATE SET
         give_remaining = excluded.give_remaining,
         escrow_quantity = excluded.escrow_quantity,
         dispense_count = excluded.dispense_count,
         status = excluded.status,
         closed_at = NULL`
    )
    .bind(
      d.tx_hash, d.tx_index, d.asset, d.source,
      d.give_quantity, d.escrow_quantity, d.give_remaining,
      d.satoshi_price, d.price, d.dispense_count, d.status,
      d.block_index, d.block_time, d.oracle_address, now
    );
}
