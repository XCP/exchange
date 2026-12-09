import { isValidAssetParam } from "../lib/crawlers";
import { cacheControl } from "../utils/cache";

interface RankResult {
  metric: string;
  label: string;
  value: number;
  rank: number;
  total: number;
  percentile: number;
  scope: "global";
  pair?: string;
}

export async function handleAssetRankings(
  request: Request,
  db: D1Database,
  asset: string
): Promise<Response> {
  if (!isValidAssetParam(asset)) {
    return Response.json({ error: "Invalid asset" }, { status: 400 });
  }
  const url = new URL(request.url);
  const upper = asset.toUpperCase();

  // Round trip 1: fetch all base asset facts in a single D1 batch instead of
  // 5 separate sequential round trips.
  const [dsRes, bestPairRes, dexAggRes, quotePairRes, collectionRes] = await db.batch([
    db
      .prepare(`SELECT total_btc_spent, total_dispense_count, unique_buyers FROM dispenser_stats WHERE asset = ?`)
      .bind(upper),
    db
      .prepare(
        `SELECT pair, total_trade_count, unique_traders FROM pair_stats
         WHERE (base_asset = ? OR quote_asset = ?) AND total_trade_count > 0
         ORDER BY total_trade_count DESC LIMIT 1`
      )
      .bind(upper, upper),
    db
      .prepare(
        `SELECT
          SUM(total_trade_count) as total_trades,
          SUM(total_volume) as total_volume,
          SUM(open_orders) as open_orders,
          COUNT(*) as pair_count,
          SUM(CASE WHEN total_trade_count > 0 THEN 1 ELSE 0 END) as active_pairs,
          SUM(unique_traders) as unique_traders
        FROM pair_stats WHERE base_asset = ? OR quote_asset = ?`
      )
      .bind(upper, upper),
    db
      .prepare(`SELECT COUNT(*) as c FROM pair_stats WHERE quote_asset = ? AND total_trade_count > 0`)
      .bind(upper),
    db
      .prepare(
        `SELECT t.slug, t.name, t.assets_count
         FROM tag_assets ta
         JOIN tags t ON ta.tag_id = t.id AND t.tag_type = 'collection'
         WHERE ta.asset = ? LIMIT 1`
      )
      .bind(upper),
  ]);

  const dsRow = dsRes.results[0] as
    | { total_btc_spent: number | null; total_dispense_count: number | null; unique_buyers: number | null }
    | undefined;
  const bestPair = bestPairRes.results[0] as
    | { pair: string; total_trade_count: number; unique_traders: number }
    | undefined;
  const dexAgg = dexAggRes.results[0] as
    | { total_trades: number; total_volume: number; open_orders: number; pair_count: number; active_pairs: number; unique_traders: number }
    | undefined;
  const quotePairCount = (quotePairRes.results[0] as { c: number } | undefined)?.c ?? 0;
  const collectionRow = collectionRes.results[0] as
    | { slug: string; name: string; assets_count: number }
    | undefined;

  // Round trip 2: batch all conditional rank COUNT(*) queries together.
  const rankQueries: D1PreparedStatement[] = [];
  const slots: Record<string, number> = {};
  const addRankQuery = (name: string, stmt: D1PreparedStatement) => {
    slots[name] = rankQueries.length;
    rankQueries.push(stmt);
  };

  if (dsRow) {
    addRankQuery("dsTotal", db.prepare(`SELECT COUNT(*) as c FROM dispenser_stats WHERE total_dispense_count > 0`));
    if (dsRow.total_btc_spent != null && dsRow.total_btc_spent > 0) {
      addRankQuery(
        "btc_spent",
        db.prepare(`SELECT COUNT(*) as c FROM dispenser_stats WHERE total_btc_spent > ?`).bind(dsRow.total_btc_spent)
      );
    }
    if (dsRow.total_dispense_count != null && dsRow.total_dispense_count > 0) {
      addRankQuery(
        "dispense_count",
        db.prepare(`SELECT COUNT(*) as c FROM dispenser_stats WHERE total_dispense_count > ?`).bind(dsRow.total_dispense_count)
      );
    }
    if (dsRow.unique_buyers != null && dsRow.unique_buyers > 0) {
      addRankQuery(
        "unique_buyers",
        db.prepare(`SELECT COUNT(*) as c FROM dispenser_stats WHERE unique_buyers > ?`).bind(dsRow.unique_buyers)
      );
    }
  }

  if (bestPair) {
    addRankQuery("psTotal", db.prepare(`SELECT COUNT(*) as c FROM pair_stats WHERE total_trade_count > 0`));
    if (bestPair.total_trade_count > 0) {
      addRankQuery(
        "dex_trades",
        db.prepare(`SELECT COUNT(*) as c FROM pair_stats WHERE total_trade_count > ?`).bind(bestPair.total_trade_count)
      );
    }
    if (bestPair.unique_traders > 0) {
      addRankQuery(
        "dex_traders",
        db.prepare(`SELECT COUNT(*) as c FROM pair_stats WHERE unique_traders > ?`).bind(bestPair.unique_traders)
      );
    }
  }

  const rankResults = rankQueries.length > 0 ? await db.batch(rankQueries) : [];
  const countOf = (name: string): number => {
    const idx = slots[name];
    if (idx === undefined) return 0;
    return (rankResults[idx]?.results[0] as { c: number } | undefined)?.c ?? 0;
  };

  const rankings: RankResult[] = [];

  if (dsRow) {
    const dsTotal = countOf("dsTotal");
    if (slots.btc_spent !== undefined && dsRow.total_btc_spent != null) {
      const rank = countOf("btc_spent");
      rankings.push({
        metric: "btc_spent", label: "BTC Volume", value: dsRow.total_btc_spent,
        rank: rank + 1, total: dsTotal, percentile: dsTotal > 0 ? ((dsTotal - rank) / dsTotal) * 100 : 0, scope: "global",
      });
    }
    if (slots.dispense_count !== undefined && dsRow.total_dispense_count != null) {
      const rank = countOf("dispense_count");
      rankings.push({
        metric: "dispense_count", label: "Dispenses", value: dsRow.total_dispense_count,
        rank: rank + 1, total: dsTotal, percentile: dsTotal > 0 ? ((dsTotal - rank) / dsTotal) * 100 : 0, scope: "global",
      });
    }
    if (slots.unique_buyers !== undefined && dsRow.unique_buyers != null) {
      const rank = countOf("unique_buyers");
      rankings.push({
        metric: "unique_buyers", label: "Unique Buyers", value: dsRow.unique_buyers,
        rank: rank + 1, total: dsTotal, percentile: dsTotal > 0 ? ((dsTotal - rank) / dsTotal) * 100 : 0, scope: "global",
      });
    }
  }

  if (bestPair) {
    const psTotal = countOf("psTotal");
    if (slots.dex_trades !== undefined) {
      const rank = countOf("dex_trades");
      rankings.push({
        metric: "dex_trades", label: "DEX Trades", value: bestPair.total_trade_count,
        rank: rank + 1, total: psTotal, percentile: psTotal > 0 ? ((psTotal - rank) / psTotal) * 100 : 0, scope: "global", pair: bestPair.pair,
      });
    }
    if (slots.dex_traders !== undefined) {
      const rank = countOf("dex_traders");
      rankings.push({
        metric: "dex_traders", label: "Unique Traders", value: bestPair.unique_traders,
        rank: rank + 1, total: psTotal, percentile: psTotal > 0 ? ((psTotal - rank) / psTotal) * 100 : 0, scope: "global", pair: bestPair.pair,
      });
    }
  }

  return Response.json(
    {
      asset: upper,
      rankings: rankings.sort((a, b) => a.rank - b.rank),
      dex: dexAgg ? {
        total_trades: dexAgg.total_trades ?? 0,
        total_volume: dexAgg.total_volume ?? 0,
        open_orders: dexAgg.open_orders ?? 0,
        pair_count: dexAgg.pair_count ?? 0,
        active_pairs: dexAgg.active_pairs ?? 0,
        unique_traders: dexAgg.unique_traders ?? 0,
      } : null,
      quote_pair_count: quotePairCount,
      collection: collectionRow ? { slug: collectionRow.slug, name: collectionRow.name, total_assets: collectionRow.assets_count } : null,
    },
    { headers: { "Cache-Control": cacheControl(url, 300) } }
  );
}
