/**
 * Populates the deal_scores table with pre-computed flip opportunity scores.
 * Each deal IS a buyable listing (open sell order or active dispenser).
 * Multiple deals per asset possible — one per listing.
 *
 * Two passes:
 * A) Open sell orders quoted in XCP/PEPECASH/BITCORN with 3+ trades on the pair
 * B) Active dispensers (BTC-priced) with 3+ dispenses on the asset
 *
 * Processes in batches of 50 to stay within D1 query budgets.
 */

const EXCLUDED_ASSETS = new Set(["XCP", "PEPECASH", "BITCORN", "BTC"]);
const EXCLUDED_ASSETS_SQL = "'XCP','PEPECASH','BITCORN','BTC'";
const SUPPORTED_QUOTES = new Set(["XCP", "PEPECASH", "BITCORN", "BTC"]);
const BATCH_SIZE = 50;
const MIN_TRADES_FOR_DEAL = 3;
const MAX_SUPPLY = 2000;          // Only score collectibles (supply < 2k)

// Only score deals from these vetted collections
const ALLOWED_COLLECTION_SLUGS = [
  'rare-pepe', 'spells-of-genesis', 'memorychain', 'force-of-will',
  'bitcorn-crops', 'oasis-mining', 'age-of-rust',
  'fake-rare', 'sarutobi-island',
];
const ALLOWED_SLUGS_SQL = ALLOWED_COLLECTION_SLUGS.map(s => `'${s}'`).join(',');

type ScoreConfidence = "HIGH" | "MEDIUM" | "LOW";

function computeConfidence(
  totalTrades: number,
  lastTradeDaysAgo: number,
): ScoreConfidence {
  // HIGH: 10+ trades AND last trade within 30 days
  if (totalTrades >= 10 && lastTradeDaysAgo <= 30) return "HIGH";
  // MEDIUM: 5+ trades AND last trade within 90 days
  if (totalTrades >= 5 && lastTradeDaysAgo <= 90) return "MEDIUM";
  return "LOW";
}

function computeWarningFlags(
  discountPct: number | null,
  median3: number | null,
  median10: number | null,
  lastTradeDaysAgo: number,
  listingAgeDays: number | null,
  totalTrades: number,
): string[] {
  const flags: string[] = [];
  if (discountPct !== null && discountPct >= 80) flags.push("extreme_discount");
  if (median3 !== null && median10 !== null && median10 > 0) {
    const divergence = Math.abs(median3 - median10) / median10;
    if (divergence > 0.3) flags.push("fair_value_shifting");
    if (median3 < median10 * 0.7) flags.push("declining_fair_value");
  }
  if (lastTradeDaysAgo > 180) flags.push("dormant_market");
  if (lastTradeDaysAgo > 60) flags.push("stale_market");
  if (listingAgeDays !== null && listingAgeDays > 90) flags.push("stale_listing");
  if (totalTrades < 5) flags.push("thin_history");
  return flags;
}

interface OrderListingRow {
  tx_hash: string;
  base_asset: string;
  quote_asset: string;
  source: string;
  price: number;
  give_remaining: number;
  pair: string;
  block_time: number;
}

interface PairStatsRow {
  pair: string;
  base_asset: string;
  quote_asset: string;
  base_asset_longname: string | null;
  last_price: number | null;
  last_trade_time: number | null;
  total_trade_count: number;
  all_time_high: number | null;
  all_time_low: number | null;
  first_trade_time: number | null;
  unique_traders: number;
  bid_count: number;
}

interface TradeRow {
  base_asset: string;
  quote_asset: string;
  price: number;
  amount: number;
  block_time: number;
  side: string;
}

interface DispenserListingRow {
  tx_hash: string;
  asset: string;
  source: string;
  price: number;
  give_remaining: number;
  block_time: number;
}

interface DispStatsRow {
  asset: string;
  last_dispense_price: number | null;
  active_dispensers: number;
  unique_buyers: number;
  total_dispense_count: number;
  first_dispense_time: number | null;
  last_dispense_time: number | null;
  asset_longname: string | null;
}

interface DispenseRow {
  asset: string;
  price: number;
  dispense_quantity: number;
  block_time: number;
}

interface TagRow {
  asset: string;
  slug: string;
  name: string;
}

function median(arr: number[]): number | null {
  if (arr.length === 0) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computeScore(
  avgDaysBetweenTrades: number,
  lastTradeDaysAgo: number,
  discountPct: number | null,
  exitLiquidity: number, // bid_count * 5 + unique_buyers * 0.5
  avgTradeVolume: number = 1, // average units per trade
  marketTotalQty: number = 0, // total units for sale across all listings
  marketListingCount: number = 0, // number of active listings
  supply: number = 0, // total asset supply
): number {
  let score = 0;
  // Frequency: base 30 pts, boosted by volume (cap multiplier at 3x for avg vol >= 3)
  const freqBase = Math.min(30, (1 / Math.max(avgDaysBetweenTrades, 0.1)) * 10);
  const volMultiplier = Math.min(3, Math.max(1, avgTradeVolume));
  score += Math.min(30, freqBase * (volMultiplier ** 0.3)); // diminishing returns
  score += Math.max(0, 20 - lastTradeDaysAgo * 0.5);
  if (discountPct !== null && discountPct > 0) {
    score += Math.min(30, discountPct * 0.6);
  }
  score += Math.min(20, exitLiquidity);

  // Market scarcity bonus/penalty (up to ±15 pts)
  // Low supply + few listings = scarce = bonus. High supply + many listings = flooded = penalty.
  if (supply > 0 && marketTotalQty > 0) {
    const pctForSale = marketTotalQty / supply;
    // pctForSale < 5% → bonus up to +15, > 20% → penalty up to -15
    score += Math.round(Math.max(-15, Math.min(15, (0.10 - pctForSale) * 150)));
  }
  // Supply scarcity bonus: supply < 100 gets up to +10 extra
  if (supply > 0 && supply < 100) {
    score += Math.round(10 * (1 - supply / 100)); // supply=1 → +10, supply=50 → +5
  }
  // Listing count bonus/penalty
  if (marketListingCount === 1) {
    score += 10; // only 1 listing = great, easy to clear
  } else if (marketListingCount === 2) {
    score += 5;
  } else if (marketListingCount > 5) {
    score -= Math.min(10, marketListingCount - 5); // 6+ listings, penalty grows
  }
  // Total qty for sale bonus: only 1 unit for sale = huge bonus
  if (marketTotalQty === 1) {
    score += 10;
  } else if (marketTotalQty <= 3) {
    score += 5;
  } else if (marketTotalQty > 20) {
    score -= Math.min(10, Math.round((marketTotalQty - 20) / 5));
  }

  return Math.round(Math.max(0, score));
}

// ===== INCREMENTAL SCORING (called per-block during sync) =====

async function flushBatches(
  db: D1Database,
  stmts: D1PreparedStatement[],
): Promise<void> {
  for (let i = 0; i < stmts.length; i += BATCH_SIZE) {
    await db.batch(stmts.slice(i, i + BATCH_SIZE));
  }
}

async function deletePairOrderDeals(
  db: D1Database,
  asset: string,
  quote: string,
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM deal_scores
       WHERE asset = ? AND quote = ? AND listing_type = 'order'`,
    )
    .bind(asset, quote)
    .run();
}

async function deleteAssetDispenserDeals(
  db: D1Database,
  asset: string,
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM deal_scores
       WHERE asset = ? AND quote = 'BTC' AND listing_type = 'dispenser'`,
    )
    .bind(asset)
    .run();
}

async function nextRefreshTimestamp(db: D1Database, now: number): Promise<number> {
  const row = await db
    .prepare(`SELECT MAX(updated_at) AS max_ts FROM deal_scores`)
    .first<{ max_ts: number | null }>();
  return Math.max(now, (row?.max_ts ?? 0) + 1);
}

/**
 * Score new/changed orders from a single block.
 * Called from syncBlocks() post-processing — only scores affected pairs.
 */
export async function scoreNewOrders(
  db: D1Database,
  affectedPairs: string[],
): Promise<number> {
  if (affectedPairs.length === 0) return 0;
  const now = Math.floor(Date.now() / 1000);
  const refreshTs = await nextRefreshTimestamp(db, now);
  let scored = 0;

  for (const pair of affectedPairs) {
    // Get pair stats
    const ps = await db
      .prepare(
        `SELECT pair, base_asset, quote_asset, base_asset_longname,
                last_price, last_trade_time, total_trade_count,
                all_time_high, all_time_low, first_trade_time,
                unique_traders, bid_count, hidden
         FROM pair_stats WHERE pair = ?`,
      )
      .bind(pair)
      .first<PairStatsRow & { hidden: number }>();

    const sepIdx = pair.lastIndexOf("_");
    const pairBase = ps?.base_asset ?? (sepIdx > 0 ? pair.slice(0, sepIdx) : null);
    const pairQuote = ps?.quote_asset ?? (sepIdx > 0 ? pair.slice(sepIdx + 1) : null);

    if (!ps || ps.hidden || ps.total_trade_count < MIN_TRADES_FOR_DEAL) {
      if (pairBase && pairQuote) await deletePairOrderDeals(db, pairBase, pairQuote);
      continue;
    }
    if (EXCLUDED_ASSETS.has(ps.base_asset) || !SUPPORTED_QUOTES.has(ps.quote_asset)) {
      await deletePairOrderDeals(db, ps.base_asset, ps.quote_asset);
      continue;
    }

    // Only score collectible assets (in an allowed collection, supply < 2k, locked, indivisible)
    const eligible = await db
      .prepare(
        `SELECT a.supply_normalized as supply FROM tag_assets ta
         JOIN tags t ON t.id = ta.tag_id AND t.slug IN (${ALLOWED_SLUGS_SQL})
         JOIN assets a ON a.asset = ta.asset AND a.supply_normalized < ${MAX_SUPPLY} AND a.locked = 1 AND a.divisible = 0
         WHERE ta.asset = ? AND t.tag_type = 'collection' LIMIT 1`,
      )
      .bind(ps.base_asset)
      .first<{ supply: number }>();
    if (!eligible) {
      await deletePairOrderDeals(db, ps.base_asset, ps.quote_asset);
      continue;
    }
    const assetSupply = eligible.supply;

    // Get recent trades for fair value
    const trades = await db
      .prepare(
        `SELECT price, amount, block_time, side
         FROM (
           SELECT price, amount, block_time, side,
                  ROW_NUMBER() OVER (ORDER BY block_time DESC) as rn
           FROM trades WHERE pair = ?
         ) WHERE rn <= 10`,
      )
      .bind(pair)
      .all<{ price: number; amount: number; block_time: number; side: string }>();

    const prices = trades.results.map((t) => t.price);
    const medianPrice = median(prices);
    if (!medianPrice || medianPrice <= 0) {
      await deletePairOrderDeals(db, ps.base_asset, ps.quote_asset);
      continue;
    }

    // Get ALL open sell orders for this pair
    const orders = await db
      .prepare(
        `SELECT tx_hash, price, give_remaining, source, block_time
         FROM orders
         WHERE pair = ? AND status = 'open' AND side = 'ask'
           AND give_remaining > 0
         ORDER BY price ASC`,
      )
      .bind(pair)
      .all<{ tx_hash: string; price: number; give_remaining: number; source: string; block_time: number }>();

    // Market supply for this asset (orders + dispensers)
    const mktOrders = await db
      .prepare(
        `SELECT COALESCE(SUM(give_remaining), 0) as qty, COUNT(*) as cnt
         FROM orders WHERE base_asset = ? AND status = 'open' AND side = 'ask' AND give_remaining > 0`,
      )
      .bind(ps.base_asset)
      .first<{ qty: number; cnt: number }>();
    const mktDisps = await db
      .prepare(
        `SELECT COALESCE(SUM(give_remaining), 0) as qty, COUNT(*) as cnt
         FROM dispensers WHERE asset = ? AND status < 10 AND give_remaining > 0 AND price > 0 AND oracle_address IS NULL`,
      )
      .bind(ps.base_asset)
      .first<{ qty: number; cnt: number }>();
    const marketTotalQty = (mktOrders?.qty ?? 0) + (mktDisps?.qty ?? 0);
    const marketListingCount = (mktOrders?.cnt ?? 0) + (mktDisps?.cnt ?? 0);

    const avgPrice = prices.reduce((s, p) => s + p, 0) / prices.length;
    const median3Price = median(prices.slice(0, 3));
    const totalTradeVolume = trades.results.reduce((s, t) => s + t.amount, 0);
    const avgTradeVolume = trades.results.length > 0 ? totalTradeVolume / trades.results.length : 1;
    const lastPrice = ps.last_price ?? trades.results[0]?.price ?? medianPrice;
    const recentSales = trades.results.slice(0, 5).map((t) => ({
      price: t.price, amount: t.amount, date: t.block_time, side: t.side,
    }));

    const firstTradeTs = ps.first_trade_time ?? now;
    const daysSinceFirst = Math.max((now - firstTradeTs) / 86400, 1);
    const avgDays = ps.total_trade_count > 1 ? daysSinceFirst / ps.total_trade_count : daysSinceFirst;
    const lastDaysAgo = ps.last_trade_time ? (now - ps.last_trade_time) / 86400 : daysSinceFirst;
    const requiredEdgePct = Math.min(10 + avgDays * 1, 50);

    // Dispenser context
    const dStats = await db
      .prepare(
        `SELECT active_dispensers, unique_buyers, cheapest_price
         FROM dispenser_stats WHERE asset = ?`,
      )
      .bind(ps.base_asset)
      .first<{ active_dispensers: number; unique_buyers: number; cheapest_price: number | null }>();

    // Tags
    const tags = await db
      .prepare(
        `SELECT t.slug, t.name FROM tag_assets ta
         JOIN tags t ON t.id = ta.tag_id
         WHERE ta.asset = ? AND t.tag_type = 'collection'`,
      )
      .bind(ps.base_asset)
      .all<{ slug: string; name: string }>();
    const collections = JSON.stringify(tags.results);

    const upserts: D1PreparedStatement[] = [];

    for (const order of orders.results) {
      if (order.price >= medianPrice) continue;
      const discountPct = Math.round(((medianPrice - order.price) / medianPrice) * 100);
      if (discountPct <= 0) continue;

      const listingAgeDays = order.block_time ? (now - order.block_time) / 86400 : null;
      const confidence = computeConfidence(ps.total_trade_count, lastDaysAgo);
      const warnings = computeWarningFlags(discountPct, median3Price, medianPrice, lastDaysAgo, listingAgeDays, ps.total_trade_count);
      const score = computeScore(
        avgDays, lastDaysAgo, discountPct,
        ps.bid_count * 5 + (dStats?.unique_buyers ?? 0) * 0.5,
        avgTradeVolume,
        marketTotalQty, marketListingCount, assetSupply,
      );

      upserts.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO deal_scores (
               listing_id, listing_type, asset, quote, asset_longname,
               listing_price, listing_qty, listing_source, listing_block_time,
               fair_value, fair_value_method, discount_pct,
               last_price, highest_price, lowest_price, average_price, median_price,
               recent_sales_json,
               total_trades, avg_days_between_trades, last_trade_days_ago,
               unique_traders, active_buy_orders,
               dispenser_cheapest_btc, dispenser_active, dispenser_unique_buyers,
               score, required_edge_pct, collections_json, updated_at,
               score_confidence, warning_flags_json, median3, total_trade_volume,
               market_total_qty, market_listing_count
             ) VALUES (?,?,?,?,?, ?,?,?,?, ?,?,?, ?,?,?,?,?, ?, ?,?,?, ?,?, ?,?,?, ?,?,?,?, ?,?,?,?, ?,?)`,
          )
          .bind(
            order.tx_hash, "order", ps.base_asset, ps.quote_asset, ps.base_asset_longname,
            order.price, order.give_remaining, order.source, order.block_time,
            medianPrice, `median_${prices.length}`, discountPct,
            lastPrice, ps.all_time_high, ps.all_time_low,
            Math.round(avgPrice * 1e8) / 1e8, medianPrice,
            JSON.stringify(recentSales),
            ps.total_trade_count, Math.round(avgDays * 10) / 10,
            Math.round(lastDaysAgo * 10) / 10,
            ps.unique_traders, ps.bid_count,
            dStats?.cheapest_price ?? null, dStats?.active_dispensers ?? 0, dStats?.unique_buyers ?? 0,
            score, Math.round(requiredEdgePct), collections, refreshTs,
            confidence, warnings.length > 0 ? JSON.stringify(warnings) : null,
            median3Price, Math.round(totalTradeVolume * 1e4) / 1e4,
            marketTotalQty, marketListingCount,
          ),
      );
      scored++;
    }

    if (upserts.length > 0) {
      await flushBatches(db, upserts);
    }
    // Remove stale order deals for this pair only AFTER upserting the fresh
    // ones so concurrent readers never see an empty window for this pair.
    await db
      .prepare(
        `DELETE FROM deal_scores
         WHERE asset = ? AND quote = ? AND listing_type = 'order'
           AND (updated_at IS NULL OR updated_at < ?)`,
      )
      .bind(ps.base_asset, ps.quote_asset, refreshTs)
      .run();
  }

  return scored;
}

/**
 * Score new/changed dispensers from a single block.
 * Called from syncBlocks() post-processing — only scores affected assets.
 */
export async function scoreNewDispensers(
  db: D1Database,
  affectedAssets: string[],
): Promise<number> {
  if (affectedAssets.length === 0) return 0;
  const now = Math.floor(Date.now() / 1000);
  const refreshTs = await nextRefreshTimestamp(db, now);
  let scored = 0;

  for (const asset of affectedAssets) {
    if (EXCLUDED_ASSETS.has(asset)) {
      await deleteAssetDispenserDeals(db, asset);
      continue;
    }

    // Only score collectible assets (in an allowed collection, supply < 2k, locked, indivisible)
    const eligible = await db
      .prepare(
        `SELECT a.supply_normalized as supply FROM tag_assets ta
         JOIN tags t ON t.id = ta.tag_id AND t.slug IN (${ALLOWED_SLUGS_SQL})
         JOIN assets a ON a.asset = ta.asset AND a.supply_normalized < ${MAX_SUPPLY} AND a.locked = 1 AND a.divisible = 0
         WHERE ta.asset = ? AND t.tag_type = 'collection' LIMIT 1`,
      )
      .bind(asset)
      .first<{ supply: number }>();
    if (!eligible) {
      await deleteAssetDispenserDeals(db, asset);
      continue;
    }
    const assetSupply = eligible.supply;

    // Get dispenser stats
    const stats = await db
      .prepare(
        `SELECT asset, asset_longname, active_dispensers, unique_buyers,
                total_dispense_count, first_dispense_time, last_dispense_time, hidden
         FROM dispenser_stats WHERE asset = ?`,
      )
      .bind(asset)
      .first<DispStatsRow & { hidden: number }>();

    if (!stats || stats.hidden || stats.total_dispense_count < MIN_TRADES_FOR_DEAL) {
      await deleteAssetDispenserDeals(db, asset);
      continue;
    }

    // Get recent dispenses for fair value
    const dispenses = await db
      .prepare(
        `SELECT price, dispense_quantity, block_time
         FROM (
           SELECT execution_price AS price, dispense_quantity, block_time,
                  ROW_NUMBER() OVER (ORDER BY block_time DESC) as rn
           FROM dispenses WHERE asset = ?
         ) WHERE rn <= 10`,
      )
      .bind(asset)
      .all<{ price: number; dispense_quantity: number; block_time: number }>();

    const prices = dispenses.results.map((d) => d.price);
    const medianPrice = median(prices);
    if (!medianPrice || medianPrice <= 0) {
      await deleteAssetDispenserDeals(db, asset);
      continue;
    }
    const median3Price = median(prices.slice(0, 3));
    const totalDispVolume = dispenses.results.reduce((s, d) => s + d.dispense_quantity, 0);
    const avgDispVolume = dispenses.results.length > 0 ? totalDispVolume / dispenses.results.length : 1;

    // Get ALL active dispensers for this asset
    const activeDisps = await db
      .prepare(
        `SELECT tx_hash, price, give_remaining, source, block_time
         FROM dispensers
         WHERE asset = ? AND status < 10 AND price > 0
           AND give_remaining > 0
           AND oracle_address IS NULL
         ORDER BY price ASC`,
      )
      .bind(asset)
      .all<{ tx_hash: string; price: number; give_remaining: number; source: string; block_time: number }>();

    // Market supply for this asset (orders + dispensers)
    const mktOrders = await db
      .prepare(
        `SELECT COALESCE(SUM(give_remaining), 0) as qty, COUNT(*) as cnt
         FROM orders WHERE base_asset = ? AND status = 'open' AND side = 'ask' AND give_remaining > 0`,
      )
      .bind(asset)
      .first<{ qty: number; cnt: number }>();
    const mktDisps = await db
      .prepare(
        `SELECT COALESCE(SUM(give_remaining), 0) as qty, COUNT(*) as cnt
         FROM dispensers WHERE asset = ? AND status < 10 AND give_remaining > 0 AND price > 0 AND oracle_address IS NULL`,
      )
      .bind(asset)
      .first<{ qty: number; cnt: number }>();
    const marketTotalQty = (mktOrders?.qty ?? 0) + (mktDisps?.qty ?? 0);
    const marketListingCount = (mktOrders?.cnt ?? 0) + (mktDisps?.cnt ?? 0);

    const avgPrice = prices.reduce((s, p) => s + p, 0) / prices.length;
    const lastPrice = dispenses.results[0]?.price ?? medianPrice;
    const recentSales = dispenses.results.slice(0, 5).map((d) => ({
      price: d.price, amount: d.dispense_quantity, date: d.block_time, side: "dispense",
    }));

    const firstDispTs = stats.first_dispense_time ?? now;
    const daysSinceFirst = Math.max((now - firstDispTs) / 86400, 1);
    const avgDays = stats.total_dispense_count > 1
      ? daysSinceFirst / stats.total_dispense_count
      : daysSinceFirst;
    const lastDaysAgo = stats.last_dispense_time
      ? (now - stats.last_dispense_time) / 86400
      : daysSinceFirst;
    const requiredEdgePct = Math.min(10 + avgDays * 1, 50);

    // Tags
    const tags = await db
      .prepare(
        `SELECT t.slug, t.name FROM tag_assets ta
         JOIN tags t ON t.id = ta.tag_id
         WHERE ta.asset = ? AND t.tag_type = 'collection'`,
      )
      .bind(asset)
      .all<{ slug: string; name: string }>();
    const collections = JSON.stringify(tags.results);

    const upserts: D1PreparedStatement[] = [];

    for (const disp of activeDisps.results) {
      if (disp.price >= medianPrice) continue;
      const discountPct = Math.round(((medianPrice - disp.price) / medianPrice) * 100);
      if (discountPct <= 0) continue;

      const listingAgeDays = disp.block_time ? (now - disp.block_time) / 86400 : null;
      const confidence = computeConfidence(stats.total_dispense_count, lastDaysAgo);
      const warnings = computeWarningFlags(discountPct, median3Price, medianPrice, lastDaysAgo, listingAgeDays, stats.total_dispense_count);
      const score = computeScore(avgDays, lastDaysAgo, discountPct, stats.unique_buyers * 0.5, avgDispVolume, marketTotalQty, marketListingCount, assetSupply);

      upserts.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO deal_scores (
               listing_id, listing_type, asset, quote, asset_longname,
               listing_price, listing_qty, listing_source, listing_block_time,
               fair_value, fair_value_method, discount_pct,
               last_price, highest_price, lowest_price, average_price, median_price,
               recent_sales_json,
               total_trades, avg_days_between_trades, last_trade_days_ago,
               unique_traders, active_buy_orders,
               dispenser_cheapest_btc, dispenser_active, dispenser_unique_buyers,
               score, required_edge_pct, collections_json, updated_at,
               score_confidence, warning_flags_json, median3, total_trade_volume,
               market_total_qty, market_listing_count
             ) VALUES (?,?,?,?,?, ?,?,?,?, ?,?,?, ?,?,?,?,?, ?, ?,?,?, ?,?, ?,?,?, ?,?,?,?, ?,?,?,?, ?,?)`,
          )
          .bind(
            disp.tx_hash, "dispenser", asset, "BTC", stats.asset_longname,
            disp.price, disp.give_remaining, disp.source, disp.block_time,
            medianPrice, `median_disp_${prices.length}`, discountPct,
            lastPrice, null, null,
            Math.round(avgPrice * 1e8) / 1e8, medianPrice,
            JSON.stringify(recentSales),
            stats.total_dispense_count, Math.round(avgDays * 10) / 10,
            Math.round(lastDaysAgo * 10) / 10,
            stats.unique_buyers, 0,
            disp.price, stats.active_dispensers, stats.unique_buyers,
            score, Math.round(requiredEdgePct), collections, refreshTs,
            confidence, warnings.length > 0 ? JSON.stringify(warnings) : null,
            median3Price, Math.round(totalDispVolume * 1e4) / 1e4,
            marketTotalQty, marketListingCount,
          ),
      );
      scored++;
    }

    if (upserts.length > 0) {
      await flushBatches(db, upserts);
    }
    await db
      .prepare(
        `DELETE FROM deal_scores
         WHERE asset = ? AND quote = 'BTC' AND listing_type = 'dispenser'
           AND (updated_at IS NULL OR updated_at < ?)`,
      )
      .bind(asset, refreshTs)
      .run();
  }

  return scored;
}

/**
 * Remove deal_scores for orders that were closed/cancelled/expired.
 */
export async function pruneClosedDeals(
  db: D1Database,
): Promise<void> {
  // Remove order deals where the order is no longer open
  await db
    .prepare(
      `DELETE FROM deal_scores
       WHERE listing_type = 'order'
         AND NOT EXISTS (
           SELECT 1 FROM orders o
           WHERE o.tx_hash = deal_scores.listing_id
             AND o.status = 'open' AND o.give_remaining > 0
         )`,
    )
    .run();

  // Remove dispenser deals where the dispenser is no longer active
  await db
    .prepare(
      `DELETE FROM deal_scores
       WHERE listing_type = 'dispenser'
         AND NOT EXISTS (
           SELECT 1 FROM dispensers d
           WHERE d.tx_hash = deal_scores.listing_id
             AND d.status < 10 AND d.give_remaining > 0
         )`,
    )
    .run();
}

export async function refreshDealScores(db: D1Database): Promise<{ processed: number }> {
  const now = Math.floor(Date.now() / 1000);
  // Upsert refreshed rows with a strictly newer timestamp, then delete stale
  // rows at the end. Never truncate deal_scores up front: concurrent /deals
  // reads would observe and cache an empty table, and a mid-sweep failure would
  // leave /deals empty until the next daily sweep.
  const refreshTs = await nextRefreshTimestamp(db, now);

  // Get all tags once (small table)
  const allTags = await db
    .prepare(
      `SELECT ta.asset, t.slug, t.name
       FROM tag_assets ta
       JOIN tags t ON t.id = ta.tag_id
       WHERE t.tag_type = 'collection'`,
    )
    .all<TagRow>();

  const tagsByAsset = new Map<string, { slug: string; name: string }[]>();
  for (const t of allTags.results) {
    const arr = tagsByAsset.get(t.asset) ?? [];
    arr.push({ slug: t.slug, name: t.name });
    tagsByAsset.set(t.asset, arr);
  }

  let totalProcessed = 0;

  // Pre-compute market supply per asset (orders + dispensers combined)
  const marketSupply = new Map<string, { totalQty: number; listingCount: number }>();

  const orderSupply = await db
    .prepare(
      `SELECT base_asset as asset, SUM(give_remaining) as total_qty, COUNT(*) as cnt
       FROM orders
       WHERE status = 'open' AND side = 'ask' AND give_remaining > 0
         AND base_asset NOT IN (${EXCLUDED_ASSETS_SQL})
       GROUP BY base_asset`,
    )
    .all<{ asset: string; total_qty: number; cnt: number }>();
  for (const r of orderSupply.results) {
    marketSupply.set(r.asset, { totalQty: r.total_qty, listingCount: r.cnt });
  }

  const dispSupply = await db
    .prepare(
      `SELECT asset, SUM(give_remaining) as total_qty, COUNT(*) as cnt
       FROM dispensers
       WHERE status < 10 AND give_remaining > 0 AND price > 0 AND oracle_address IS NULL
         AND asset NOT IN (${EXCLUDED_ASSETS_SQL})
       GROUP BY asset`,
    )
    .all<{ asset: string; total_qty: number; cnt: number }>();
  for (const r of dispSupply.results) {
    const existing = marketSupply.get(r.asset);
    if (existing) {
      existing.totalQty += r.total_qty;
      existing.listingCount += r.cnt;
    } else {
      marketSupply.set(r.asset, { totalQty: r.total_qty, listingCount: r.cnt });
    }
  }

  // ===== Pass A: Open sell orders (XCP/PEPECASH/BITCORN quoted) =====
  totalProcessed += await processOrderDeals(db, now, refreshTs, tagsByAsset, marketSupply);

  // ===== Pass B: Active dispensers (BTC quoted) =====
  totalProcessed += await processDispenserDeals(db, now, refreshTs, tagsByAsset, marketSupply);

  // Delete listings that were not refreshed during this sweep
  await db
    .prepare(`DELETE FROM deal_scores WHERE updated_at IS NULL OR updated_at < ?`)
    .bind(refreshTs)
    .run();

  return { processed: totalProcessed };
}

async function processOrderDeals(
  db: D1Database,
  now: number,
  refreshTs: number,
  tagsByAsset: Map<string, { slug: string; name: string }[]>,
  marketSupply: Map<string, { totalQty: number; listingCount: number }>,
): Promise<number> {
  // Get all open sell orders for non-excluded assets in supported quotes
  const allOrders = await db
    .prepare(
      `SELECT o.tx_hash, o.base_asset, o.quote_asset, o.source, o.price, o.give_remaining, o.pair, o.block_time
       FROM orders o
       JOIN pair_stats ps ON ps.pair = o.pair
       JOIN assets a ON a.asset = o.base_asset AND a.supply_normalized < ${MAX_SUPPLY} AND a.locked = 1 AND a.divisible = 0
       WHERE o.status = 'open'
         AND o.side = 'ask'
         AND o.give_remaining > 0
         AND o.base_asset NOT IN (${EXCLUDED_ASSETS_SQL})
         AND o.quote_asset IN ('XCP', 'PEPECASH', 'BITCORN', 'BTC')
         AND ps.hidden = 0
         AND ps.total_trade_count >= ${MIN_TRADES_FOR_DEAL}
         AND o.base_asset IN (SELECT ta.asset FROM tag_assets ta JOIN tags t ON t.id = ta.tag_id WHERE t.tag_type = 'collection' AND t.slug IN (${ALLOWED_SLUGS_SQL}))
       ORDER BY o.price ASC
       LIMIT 1000`,
    )
    .all<OrderListingRow>();

  const orders = allOrders.results;
  if (orders.length === 0) return 0;

  // Get pair stats for all relevant pairs
  const uniquePairs = [...new Set(orders.map((o) => o.pair))];
  const pairStatsMap = new Map<string, PairStatsRow>();

  for (let i = 0; i < uniquePairs.length; i += BATCH_SIZE) {
    const batch = uniquePairs.slice(i, i + BATCH_SIZE);
    const ph = batch.map((_, j) => `?${j + 1}`).join(",");
    const result = await db
      .prepare(
        `SELECT pair, base_asset, quote_asset, base_asset_longname,
                last_price, last_trade_time, total_trade_count,
                all_time_high, all_time_low, first_trade_time,
                unique_traders, bid_count
         FROM pair_stats
         WHERE pair IN (${ph})`,
      )
      .bind(...batch)
      .all<PairStatsRow>();
    for (const ps of result.results) {
      pairStatsMap.set(ps.pair, ps);
    }
  }

  // Get recent trades for all relevant pairs (last 10 per pair)
  const tradesByPair = new Map<string, TradeRow[]>();
  for (let i = 0; i < uniquePairs.length; i += BATCH_SIZE) {
    const batch = uniquePairs.slice(i, i + BATCH_SIZE);
    const ph = batch.map((_, j) => `?${j + 1}`).join(",");
    const result = await db
      .prepare(
        `SELECT base_asset, quote_asset, price, amount, block_time, side
         FROM (
           SELECT base_asset, quote_asset, price, amount, block_time, side,
                  ROW_NUMBER() OVER (PARTITION BY pair ORDER BY block_time DESC) as rn
           FROM trades
           WHERE pair IN (${ph})
         )
         WHERE rn <= 10`,
      )
      .bind(...batch)
      .all<TradeRow>();
    for (const t of result.results) {
      const key = `${t.base_asset}_${t.quote_asset}`;
      const arr = tradesByPair.get(key) ?? [];
      arr.push(t);
      tradesByPair.set(key, arr);
    }
  }

  // Get dispenser stats for context
  const uniqueAssets = [...new Set(orders.map((o) => o.base_asset))];
  const dispByAsset = new Map<string, { cheapest_price: number | null; active_dispensers: number; unique_buyers: number }>();
  for (let i = 0; i < uniqueAssets.length; i += BATCH_SIZE) {
    const batch = uniqueAssets.slice(i, i + BATCH_SIZE);
    const ph = batch.map((_, j) => `?${j + 1}`).join(",");
    const result = await db
      .prepare(
        `SELECT ds.asset, ds.active_dispensers, ds.unique_buyers, ds.cheapest_price
         FROM dispenser_stats ds
         WHERE ds.asset IN (${ph})`,
      )
      .bind(...batch)
      .all<{ asset: string; active_dispensers: number; unique_buyers: number; cheapest_price: number | null }>();
    for (const d of result.results) {
      dispByAsset.set(d.asset, d);
    }
  }

  // Get asset supply for scarcity scoring
  const supplyByAsset = new Map<string, number>();
  for (let i = 0; i < uniqueAssets.length; i += BATCH_SIZE) {
    const batch = uniqueAssets.slice(i, i + BATCH_SIZE);
    const ph = batch.map((_, j) => `?${j + 1}`).join(",");
    const result = await db
      .prepare(`SELECT asset, supply_normalized FROM assets WHERE asset IN (${ph})`)
      .bind(...batch)
      .all<{ asset: string; supply_normalized: number }>();
    for (const a of result.results) {
      supplyByAsset.set(a.asset, a.supply_normalized);
    }
  }

  // Score each order listing
  let processed = 0;
  const upserts: D1PreparedStatement[] = [];

  for (const order of orders) {
    const ps = pairStatsMap.get(order.pair);
    if (!ps) continue;

    const pairKey = `${order.base_asset}_${order.quote_asset}`;
    const trades = tradesByPair.get(pairKey) ?? [];
    if (trades.length === 0) continue;

    const prices = trades.map((t) => t.price);
    const medianPrice = median(prices);
    if (medianPrice === null || medianPrice <= 0) continue;

    // Only care about listings below fair value
    if (order.price >= medianPrice) continue;

    const discountPct = Math.round(((medianPrice - order.price) / medianPrice) * 100);
    if (discountPct <= 0) continue;

    const avgPrice = prices.reduce((s, p) => s + p, 0) / prices.length;
    const median3Price = median(prices.slice(0, 3));
    const totalTradeVolume = trades.reduce((s, t) => s + t.amount, 0);
    const avgTradeVolume = trades.length > 0 ? totalTradeVolume / trades.length : 1;
    const lastPrice = ps.last_price ?? trades[0].price;

    const recentSales = trades.slice(0, 5).map((t) => ({
      price: t.price,
      amount: t.amount,
      date: t.block_time,
      side: t.side,
    }));

    const firstTradeTs = ps.first_trade_time ?? now;
    const daysSinceFirst = Math.max((now - firstTradeTs) / 86400, 1);
    const avgDaysBetweenTrades =
      ps.total_trade_count > 1 ? daysSinceFirst / ps.total_trade_count : daysSinceFirst;
    const lastTradeDaysAgo = ps.last_trade_time
      ? (now - ps.last_trade_time) / 86400
      : daysSinceFirst;

    const requiredEdgePct = Math.min(15 + avgDaysBetweenTrades * 1, 50);

    const dStats = dispByAsset.get(order.base_asset);

    const listingAgeDays = order.block_time ? (now - order.block_time) / 86400 : null;
    const confidence = computeConfidence(ps.total_trade_count, lastTradeDaysAgo);
    const warnings = computeWarningFlags(discountPct, median3Price, medianPrice, lastTradeDaysAgo, listingAgeDays, ps.total_trade_count);
    const mkt = marketSupply.get(order.base_asset);
    const assetSupply = supplyByAsset.get(order.base_asset) ?? 0;
    const score = computeScore(
      avgDaysBetweenTrades, lastTradeDaysAgo, discountPct,
      ps.bid_count * 5 + (dStats?.unique_buyers ?? 0) * 0.5,
      avgTradeVolume,
      mkt?.totalQty ?? 0, mkt?.listingCount ?? 0, assetSupply,
    );

    const collections = tagsByAsset.get(order.base_asset) ?? [];

    upserts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO deal_scores (
             listing_id, listing_type, asset, quote, asset_longname,
             listing_price, listing_qty, listing_source, listing_block_time,
             fair_value, fair_value_method, discount_pct,
             last_price, highest_price, lowest_price, average_price, median_price,
             recent_sales_json,
             total_trades, avg_days_between_trades, last_trade_days_ago,
             unique_traders, active_buy_orders,
             dispenser_cheapest_btc, dispenser_active, dispenser_unique_buyers,
             score, required_edge_pct, collections_json, updated_at,
             score_confidence, warning_flags_json, median3, total_trade_volume,
             market_total_qty, market_listing_count
           ) VALUES (?,?,?,?,?, ?,?,?,?, ?,?,?, ?,?,?,?,?, ?, ?,?,?, ?,?, ?,?,?, ?,?,?,?, ?,?,?,?, ?,?)`,
        )
        .bind(
          order.tx_hash, "order", order.base_asset, order.quote_asset, ps.base_asset_longname,
          order.price, order.give_remaining, order.source, order.block_time,
          medianPrice, `median_${prices.length}`, discountPct,
          lastPrice, ps.all_time_high, ps.all_time_low,
          Math.round(avgPrice * 1e8) / 1e8, medianPrice,
          JSON.stringify(recentSales),
          ps.total_trade_count, Math.round(avgDaysBetweenTrades * 10) / 10,
          Math.round(lastTradeDaysAgo * 10) / 10,
          ps.unique_traders, ps.bid_count,
          dStats?.cheapest_price ?? null, dStats?.active_dispensers ?? 0, dStats?.unique_buyers ?? 0,
          score, Math.round(requiredEdgePct), JSON.stringify(collections), refreshTs,
          confidence, warnings.length > 0 ? JSON.stringify(warnings) : null,
          median3Price, Math.round(totalTradeVolume * 1e4) / 1e4,
          mkt?.totalQty ?? null, mkt?.listingCount ?? null,
        ),
    );

    processed++;

    // Flush batch
    if (upserts.length >= BATCH_SIZE) {
      await db.batch(upserts);
      upserts.length = 0;
    }
  }

  if (upserts.length > 0) {
    await db.batch(upserts);
  }

  return processed;
}

async function processDispenserDeals(
  db: D1Database,
  now: number,
  refreshTs: number,
  tagsByAsset: Map<string, { slug: string; name: string }[]>,
  marketSupply: Map<string, { totalQty: number; listingCount: number }>,
): Promise<number> {
  // Get all active dispensers with dispense history (non-oracle, with remaining qty)
  const allDispensers = await db
    .prepare(
      `SELECT d.tx_hash, d.asset, d.source, d.price, d.give_remaining, d.block_time
       FROM dispensers d
       JOIN dispenser_stats ds ON ds.asset = d.asset
       JOIN assets a ON a.asset = d.asset AND a.supply_normalized < ${MAX_SUPPLY} AND a.locked = 1 AND a.divisible = 0
       WHERE d.status < 10
         AND d.price > 0
         AND d.give_remaining > 0
         AND d.oracle_address IS NULL
         AND d.asset NOT IN (${EXCLUDED_ASSETS_SQL})
         AND ds.hidden = 0
         AND ds.total_dispense_count >= ${MIN_TRADES_FOR_DEAL}
         AND d.asset IN (SELECT ta.asset FROM tag_assets ta JOIN tags t ON t.id = ta.tag_id WHERE t.tag_type = 'collection' AND t.slug IN (${ALLOWED_SLUGS_SQL}))
       ORDER BY d.price ASC
       LIMIT 2000`,
    )
    .all<DispenserListingRow>();

  const dispensers = allDispensers.results;
  if (dispensers.length === 0) return 0;

  // Get dispenser stats for all relevant assets
  const uniqueAssets = [...new Set(dispensers.map((d) => d.asset))];
  const statsMap = new Map<string, DispStatsRow>();

  for (let i = 0; i < uniqueAssets.length; i += BATCH_SIZE) {
    const batch = uniqueAssets.slice(i, i + BATCH_SIZE);
    const ph = batch.map((_, j) => `?${j + 1}`).join(",");
    const result = await db
      .prepare(
        `SELECT asset, last_dispense_price, active_dispensers, unique_buyers,
                total_dispense_count, first_dispense_time, last_dispense_time, asset_longname
         FROM dispenser_stats
         WHERE asset IN (${ph})`,
      )
      .bind(...batch)
      .all<DispStatsRow>();
    for (const s of result.results) {
      statsMap.set(s.asset, s);
    }
  }

  // Get recent dispenses for all relevant assets (last 10 per asset)
  const dispensesByAsset = new Map<string, DispenseRow[]>();
  for (let i = 0; i < uniqueAssets.length; i += BATCH_SIZE) {
    const batch = uniqueAssets.slice(i, i + BATCH_SIZE);
    const ph = batch.map((_, j) => `?${j + 1}`).join(",");
    const result = await db
      .prepare(
        `SELECT asset, price, dispense_quantity, block_time
         FROM (
           SELECT asset, execution_price AS price, dispense_quantity, block_time,
                  ROW_NUMBER() OVER (PARTITION BY asset ORDER BY block_time DESC) as rn
           FROM dispenses
           WHERE asset IN (${ph})
         )
         WHERE rn <= 10`,
      )
      .bind(...batch)
      .all<DispenseRow>();
    for (const d of result.results) {
      const arr = dispensesByAsset.get(d.asset) ?? [];
      arr.push(d);
      dispensesByAsset.set(d.asset, arr);
    }
  }

  // Get asset supply for scarcity scoring
  const supplyByAsset = new Map<string, number>();
  for (let i = 0; i < uniqueAssets.length; i += BATCH_SIZE) {
    const batch = uniqueAssets.slice(i, i + BATCH_SIZE);
    const ph = batch.map((_, j) => `?${j + 1}`).join(",");
    const result = await db
      .prepare(`SELECT asset, supply_normalized FROM assets WHERE asset IN (${ph})`)
      .bind(...batch)
      .all<{ asset: string; supply_normalized: number }>();
    for (const a of result.results) {
      supplyByAsset.set(a.asset, a.supply_normalized);
    }
  }

  // Score each dispenser listing
  let processed = 0;
  const upserts: D1PreparedStatement[] = [];

  for (const disp of dispensers) {
    const stats = statsMap.get(disp.asset);
    if (!stats) continue;

    const dispenses = dispensesByAsset.get(disp.asset) ?? [];
    if (dispenses.length === 0) continue;

    const prices = dispenses.map((d) => d.price);
    const medianPrice = median(prices);
    if (medianPrice === null || medianPrice <= 0) continue;

    // Only care about dispensers priced below fair value
    if (disp.price >= medianPrice) continue;

    const discountPct = Math.round(((medianPrice - disp.price) / medianPrice) * 100);
    if (discountPct <= 0) continue;

    const avgPrice = prices.reduce((s, p) => s + p, 0) / prices.length;
    const median3Price = median(prices.slice(0, 3));
    const totalDispVolume = dispenses.reduce((s, d) => s + d.dispense_quantity, 0);
    const avgDispVolume = dispenses.length > 0 ? totalDispVolume / dispenses.length : 1;
    const lastPrice = dispenses[0].price;

    const recentSales = dispenses.slice(0, 5).map((d) => ({
      price: d.price,
      amount: d.dispense_quantity,
      date: d.block_time,
      side: "dispense",
    }));

    const firstDispenseTs = stats.first_dispense_time ?? now;
    const daysSinceFirst = Math.max((now - firstDispenseTs) / 86400, 1);
    const avgDaysBetweenTrades =
      stats.total_dispense_count > 1
        ? daysSinceFirst / stats.total_dispense_count
        : daysSinceFirst;
    const lastTradeDaysAgo = stats.last_dispense_time
      ? (now - stats.last_dispense_time) / 86400
      : daysSinceFirst;

    const requiredEdgePct = Math.min(15 + avgDaysBetweenTrades * 1, 50);

    const listingAgeDays = disp.block_time ? (now - disp.block_time) / 86400 : null;
    const confidence = computeConfidence(stats.total_dispense_count, lastTradeDaysAgo);
    const warnings = computeWarningFlags(discountPct, median3Price, medianPrice, lastTradeDaysAgo, listingAgeDays, stats.total_dispense_count);
    const mkt = marketSupply.get(disp.asset);
    const assetSupply = supplyByAsset.get(disp.asset) ?? 0;
    const score = computeScore(avgDaysBetweenTrades, lastTradeDaysAgo, discountPct, stats.unique_buyers * 0.5, avgDispVolume, mkt?.totalQty ?? 0, mkt?.listingCount ?? 0, assetSupply);

    const collections = tagsByAsset.get(disp.asset) ?? [];

    upserts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO deal_scores (
             listing_id, listing_type, asset, quote, asset_longname,
             listing_price, listing_qty, listing_source, listing_block_time,
             fair_value, fair_value_method, discount_pct,
             last_price, highest_price, lowest_price, average_price, median_price,
             recent_sales_json,
             total_trades, avg_days_between_trades, last_trade_days_ago,
             unique_traders, active_buy_orders,
             dispenser_cheapest_btc, dispenser_active, dispenser_unique_buyers,
             score, required_edge_pct, collections_json, updated_at,
             score_confidence, warning_flags_json, median3, total_trade_volume,
             market_total_qty, market_listing_count
           ) VALUES (?,?,?,?,?, ?,?,?,?, ?,?,?, ?,?,?,?,?, ?, ?,?,?, ?,?, ?,?,?, ?,?,?,?, ?,?,?,?, ?,?)`,
        )
        .bind(
          disp.tx_hash, "dispenser", disp.asset, "BTC", stats.asset_longname,
          disp.price, disp.give_remaining, disp.source, disp.block_time,
          medianPrice, `median_disp_${prices.length}`, discountPct,
          lastPrice, null, null,
          Math.round(avgPrice * 1e8) / 1e8, medianPrice,
          JSON.stringify(recentSales),
          stats.total_dispense_count, Math.round(avgDaysBetweenTrades * 10) / 10,
          Math.round(lastTradeDaysAgo * 10) / 10,
          stats.unique_buyers, 0,
          disp.price, stats.active_dispensers, stats.unique_buyers,
          score, Math.round(requiredEdgePct), JSON.stringify(collections), refreshTs,
          confidence, warnings.length > 0 ? JSON.stringify(warnings) : null,
          median3Price, Math.round(totalDispVolume * 1e4) / 1e4,
          mkt?.totalQty ?? null, mkt?.listingCount ?? null,
        ),
    );

    processed++;

    if (upserts.length >= BATCH_SIZE) {
      await db.batch(upserts);
      upserts.length = 0;
    }
  }

  if (upserts.length > 0) {
    await db.batch(upserts);
  }

  return processed;
}
