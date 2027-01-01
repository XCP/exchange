import { cacheControl, listCacheControl } from "../utils/cache";
import { cachedCount } from "../lib/d1-cache";
import { parseLimit, parseOffset } from "../utils/params";
import { collectionColumns } from "../utils/collection";

export async function handleOrdersLatest(
  request: Request,
  db: D1Database
): Promise<Response> {
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const asset = url.searchParams.get("asset");
  const baseAsset = url.searchParams.get("base_asset");
  const quoteAsset = url.searchParams.get("quote_asset");
  const source = url.searchParams.get("source");
  const sort = url.searchParams.get("sort") ?? "block_index:desc";
  const limit = parseLimit(url.searchParams.get("limit"), 250, 500);
  const offset = parseOffset(url.searchParams.get("offset"));

  const validStatuses = ["open", "filled", "expired", "cancelled", "invalid"];
  if (status && !validStatuses.includes(status)) {
    return Response.json({ error: "Invalid status" }, { status: 400 });
  }

  const columns = `o.tx_hash, o.pair, o.base_asset, o.quote_asset, o.source, o.side, o.price, o.amount,
                    o.give_quantity, o.get_quantity, o.give_remaining, o.get_remaining, o.remaining,
                    o.expire_index, o.block_index, o.block_time, o.status,
                    ps.base_asset_longname, ps.quote_asset_longname,
                    ${collectionColumns("o.base_asset")}`;

  // Names are matched loosely when nothing goes by the one given, for searching.
  // `exact=1` is a page about one asset, where another's orders are wrong.
  const byName = url.searchParams.get("exact") === "1";
  const conditions: string[] = [];
  const binds: (string | number)[] = [];

  if (status) {
    conditions.push(`o.status = ?`);
    binds.push(status);
  } else {
    // Exclude invalid orders from unfiltered views
    conditions.push(`o.status != 'invalid'`);
  }

  if (asset) {
    const upper = asset.toUpperCase();
    const exactCheck = byName || await db
      .prepare(`SELECT 1 FROM orders WHERE base_asset = ? OR quote_asset = ? LIMIT 1`)
      .bind(upper, upper)
      .first();
    if (exactCheck) {
      conditions.push(`(o.base_asset = ? OR o.quote_asset = ?)`);
      binds.push(upper, upper);
    } else {
      conditions.push(`(o.base_asset LIKE ? OR o.quote_asset LIKE ? OR ps.base_asset_longname LIKE ?)`);
      binds.push(`%${asset}%`, `%${asset}%`, `%${asset}%`);
    }
  }

  if (baseAsset) {
    const upper = baseAsset.toUpperCase();
    const exactCheck = byName || await db
      .prepare(`SELECT 1 FROM orders WHERE base_asset = ? LIMIT 1`)
      .bind(upper)
      .first();
    if (exactCheck) {
      conditions.push(`o.base_asset = ?`);
      binds.push(upper);
    } else {
      conditions.push(`(o.base_asset LIKE ? OR ps.base_asset_longname LIKE ?)`);
      binds.push(`%${baseAsset}%`, `%${baseAsset}%`);
    }
  }

  if (quoteAsset) {
    const upper = quoteAsset.toUpperCase();
    const exactCheck = byName || await db
      .prepare(`SELECT 1 FROM orders WHERE quote_asset = ? LIMIT 1`)
      .bind(upper)
      .first();
    if (exactCheck) {
      conditions.push(`o.quote_asset = ?`);
      binds.push(upper);
    } else {
      conditions.push(`o.quote_asset LIKE ?`);
      binds.push(`%${quoteAsset}%`);
    }
  }

  if (source) {
    conditions.push(`o.source = ?`);
    binds.push(source);
  }

  const side = url.searchParams.get("side");
  if (side === "buy" || side === "sell") {
    conditions.push(`o.side = ?`);
    binds.push(side === "buy" ? "bid" : "ask");
  }

  // Leaves out what a site trading without BTCPay cannot fill: orders with
  // bitcoin on a side, and those with a rounding crumb left. Asked for here so
  // that pages come back full and the total counts what is shown.
  const fillable = url.searchParams.get("fillable") === "1";
  if (fillable) {
    conditions.push(`o.base_asset != 'BTC' AND o.quote_asset != 'BTC' AND o.remaining > o.amount * 0.01`);
  }

  const includeHidden = url.searchParams.get("include_hidden");
  if (!includeHidden) {
    conditions.push(`(ps.hidden IS NULL OR ps.hidden = 0)`);
  }

  const tag = url.searchParams.get("tag");
  let tagId: number | null = null;
  if (tag) {
    const tagType = url.searchParams.get("tag_type") ?? "collection";
    const tagRow = await db
      .prepare(`SELECT id FROM tags WHERE slug = ? AND tag_type = ?`)
      .bind(tag, tagType)
      .first<{ id: number }>();
    if (tagRow) {
      conditions.push(
        // What the order is about, not what it is priced in: PEPECASH is a Rare
        // Pepe, and everything priced in it is not.
        `o.base_asset IN (SELECT asset FROM tag_assets WHERE tag_id = ?)`
      );
      binds.push(tagRow.id);
      tagId = tagRow.id;
    } else {
      return Response.json(
        { orders: [], total: 0, limit, offset },
        { headers: { "Cache-Control": cacheControl(url, 60) } }
      );
    }
  }

  const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";
  const orderBy = sort === "expire_index:asc"
    ? ` ORDER BY o.expire_index IS NULL ASC, o.expire_index ASC, o.rowid DESC`
    : sort === "expire_index:desc"
      // Orders that never expire sort last by themselves here, and saying so again would cost the index.
      ? ` ORDER BY o.expire_index DESC, o.rowid DESC`
      : sort === "price:asc"
        ? ` ORDER BY o.price ASC, o.rowid DESC`
        : sort === "price:desc"
          ? ` ORDER BY o.price DESC, o.rowid DESC`
          // Many orders share a block, so the row settles which page each is on.
          : ` ORDER BY o.block_index DESC, o.rowid DESC`;

  // The page is settled first and only its rows are filled in. Asked for in one
  // go, every matching row has its columns and collection looked up to be sorted.
  const dataQuery = `SELECT ${columns}
    FROM (SELECT o.rowid AS id FROM orders o LEFT JOIN pair_stats ps ON o.pair = ps.pair${whereClause}${orderBy} LIMIT ? OFFSET ?) page
    CROSS JOIN orders o ON o.rowid = page.id LEFT JOIN pair_stats ps ON o.pair = ps.pair${orderBy}`;
  const countQuery = `SELECT COUNT(*) as total FROM orders o LEFT JOIN pair_stats ps ON o.pair = ps.pair${whereClause}`;

  const dataStmt = db.prepare(dataQuery).bind(...binds, limit, offset);

  // `count=0` opts out of the exact total.
  //
  // COUNT(*) over a status is O(matching rows) and no index removes that --
  // 'filled' matches 259,993 orders, and counting them through the pair_stats
  // join to evaluate `hidden` reads 519,986 rows in 309ms to produce a single
  // number. Once idx_orders_status_block dropped the data query to 20 rows,
  // this became essentially the entire cost of the endpoint.
  //
  // The homepage's Recent Activity card asks for ten rows and renders no
  // pagination, so it was paying half a million rows for a total it destructs
  // away. The explore page does page and still needs it, so the exact count
  // stays the default and the caller that does not want it says so.
  const wantTotal = url.searchParams.get("count") !== "0";
  const canUseStatusCounts =
    !fillable && !asset && !baseAsset && !quoteAsset && !source && side !== "buy" && side !== "sell" && !tag;

  let dataResult: D1Result;
  let total: number | null = null;

  if (wantTotal && canUseStatusCounts) {
    const summaryStmt = status
      ? db
          .prepare(`SELECT total_count, hidden_count FROM order_status_counts WHERE status = ?`)
          .bind(status)
      : db.prepare(
          `SELECT COALESCE(SUM(total_count), 0) AS total_count,
                  COALESCE(SUM(hidden_count), 0) AS hidden_count,
                  COUNT(*) AS status_rows
           FROM order_status_counts
           WHERE status != 'invalid'`
        );
    try {
      const [data, summary] = await db.batch([dataStmt, summaryStmt]);
      dataResult = data;
      const row = summary.results[0] as
        | { total_count: number; hidden_count: number; status_rows?: number }
        | undefined;
      const hasSummary = status ? row !== undefined : (row?.status_rows ?? 0) > 0;
      if (hasSummary && row) {
        total = includeHidden ? row.total_count : Math.max(0, row.total_count - row.hidden_count);
      } else if (dataResult.results.length === 0) {
        total = 0;
      } else {
        const countStmt = binds.length > 0
          ? db.prepare(countQuery).bind(...binds)
          : db.prepare(countQuery);
        const countResult = await countStmt.first<{ total: number }>();
        total = countResult?.total ?? 0;
      }
    } catch {
      const countStmt = binds.length > 0
        ? db.prepare(countQuery).bind(...binds)
        : db.prepare(countQuery);
      const [data, countResult] = await db.batch([dataStmt, countStmt]);
      dataResult = data;
      total = (countResult.results[0] as { total: number })?.total ?? 0;
    }
  } else if (wantTotal) {
    const countStmt = binds.length > 0
      ? db.prepare(countQuery).bind(...binds)
      : db.prepare(countQuery);
    if (asset || baseAsset || quoteAsset || source) {
      const [data, countResult] = await db.batch([dataStmt, countStmt]);
      dataResult = data;
      total = (countResult.results[0] as { total: number })?.total ?? 0;
    } else {
      // The same total for every page of the list, so it is counted once.
      const sideKey = side === "buy" || side === "sell" ? side : "all";
      [dataResult, total] = await Promise.all([
        dataStmt.all(),
        cachedCount(db, `orders/${status || "all"}/${sideKey}/${fillable ? 1 : 0}/${includeHidden ? 1 : 0}/${tagId ?? "-"}`, countStmt),
      ]);
    }
  } else {
    dataResult = await dataStmt.all();
  }

  return Response.json(
    { orders: dataResult.results, total, limit, offset },
    { headers: { "Cache-Control": listCacheControl(url, 60) } }
  );
}
