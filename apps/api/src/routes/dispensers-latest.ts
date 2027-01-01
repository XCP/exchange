import { cacheControl, listCacheControl } from "../utils/cache";
import { cachedCount } from "../lib/d1-cache";
import { parseLimit, parseOffset } from "../utils/params";
import { collectionColumns } from "../utils/collection";

export async function handleDispensersLatest(
  request: Request,
  db: D1Database
): Promise<Response> {
  const url = new URL(request.url);
  const asset = url.searchParams.get("asset");
  /** Only this asset, never one with a similar name: see /orders/latest. */
  const byName = url.searchParams.get("exact") === "1";
  const source = url.searchParams.get("source");
  const limit = parseLimit(url.searchParams.get("limit"), 250, 500);
  const offset = parseOffset(url.searchParams.get("offset"));

  const status = url.searchParams.get("status");
  const conditions: string[] = [];
  const binds: (string | number)[] = [];

  if (status === "open") {
    conditions.push(`d.status < 10`);
  } else if (status === "closing") {
    conditions.push(`d.status = 11`);
  } else if (status === "closed") {
    conditions.push(`d.status = 10`);
  }

  if (asset) {
    const upper = asset.toUpperCase();
    // Check for exact match first; fall back to fuzzy
    const exactCheck = byName || await db
      .prepare(`SELECT 1 FROM dispensers WHERE asset = ? LIMIT 1`)
      .bind(upper)
      .first();
    if (exactCheck) {
      conditions.push(`d.asset = ?`);
      binds.push(upper);
    } else {
      conditions.push(`d.asset LIKE ?`);
      binds.push(`%${asset}%`);
    }
  }

  if (source) {
    conditions.push(`d.source = ?`);
    binds.push(source);
  }

  const includeHidden = url.searchParams.get("include_hidden");
  if (!includeHidden) {
    conditions.push(
      `d.asset NOT IN (SELECT asset FROM dispenser_stats WHERE hidden = 1)`
    );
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
        `d.asset IN (SELECT asset FROM tag_assets WHERE tag_id = ?)`
      );
      binds.push(tagRow.id);
      tagId = tagRow.id;
    } else {
      return Response.json(
        { dispensers: [], total: 0, limit, offset },
        { headers: { "Cache-Control": cacheControl(url, 30) } }
      );
    }
  }

  const columns = `d.tx_hash, d.asset, ds_ln.asset_longname, d.source, d.give_quantity, d.escrow_quantity,
                      d.give_remaining, d.satoshi_price, d.price, d.dispense_count,
                      d.status, d.block_index, d.block_time,
                      ${collectionColumns("d.asset")}`;
  const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";
  const joinClause = ` LEFT JOIN dispenser_stats ds_ln ON d.asset = ds_ln.asset`;

  const sort = url.searchParams.get("sort");
  let orderClause = "ORDER BY d.block_index DESC, d.rowid DESC";
  if (sort === "price") orderClause = "ORDER BY d.price ASC, d.rowid DESC";
  else if (sort === "price_desc") orderClause = "ORDER BY d.price DESC";
  else if (sort === "dispenses") orderClause = "ORDER BY d.dispense_count DESC, d.rowid DESC";
  else if (sort === "time") orderClause = "ORDER BY d.block_index ASC";
  else if (sort === "time_desc") orderClause = "ORDER BY d.block_index DESC";

  // The page first, then its columns: see /orders/latest.
  const dataQuery = `SELECT ${columns}
    FROM (SELECT d.rowid AS id FROM dispensers d${whereClause} ${orderClause} LIMIT ? OFFSET ?) page
    CROSS JOIN dispensers d ON d.rowid = page.id${joinClause} ${orderClause}`;
  const countQuery = `SELECT COUNT(*) as total FROM dispensers d${whereClause}`;

  const dataStmt = db.prepare(dataQuery).bind(...binds, limit, offset);

  // `count=0` opts out of the exact total, the same trade as /orders/latest.
  //
  // Smaller than its sibling below -- dispensers holds ~18,000 rows, not the
  // whole dispense ledger -- but the homepage card discards this total too,
  // and a count nobody reads is worth nothing at any size.
  const wantTotal = url.searchParams.get("count") !== "0";

  let dataResult: D1Result;
  let total: number | null = null;

  if (wantTotal) {
    const countStmt = binds.length > 0
      ? db.prepare(countQuery).bind(...binds)
      : db.prepare(countQuery);
    if (asset || source) {
      const [data, countResult] = await db.batch([dataStmt, countStmt]);
      dataResult = data;
      total = (countResult.results[0] as { total: number })?.total ?? 0;
    } else {
      // The same total for every page of the list, so it is counted once.
      [dataResult, total] = await Promise.all([
        dataStmt.all(),
        cachedCount(db, `dispensers/${["open", "closing", "closed"].includes(status ?? "") ? status : "all"}/${includeHidden ? 1 : 0}/${tagId ?? "-"}`, countStmt),
      ]);
    }
  } else {
    dataResult = await dataStmt.all();
  }

  return Response.json(
    { dispensers: dataResult.results, total, limit, offset },
    { headers: { "Cache-Control": listCacheControl(url, 30) } }
  );
}

export async function handleDispensesLatest(
  request: Request,
  db: D1Database
): Promise<Response> {
  const url = new URL(request.url);
  const asset = url.searchParams.get("asset");
  /** Only this asset, never one with a similar name: see /orders/latest. */
  const byName = url.searchParams.get("exact") === "1";
  const limit = parseLimit(url.searchParams.get("limit"), 250, 500);
  const offset = parseOffset(url.searchParams.get("offset"));

  const conditions: string[] = ["e.dispense_quantity > 0"];
  const binds: (string | number)[] = [];

  const includeHiddenDispenses = url.searchParams.get("include_hidden");
  if (!includeHiddenDispenses) {
    conditions.push(
      `e.asset NOT IN (SELECT asset FROM dispenser_stats WHERE hidden = 1)`
    );
  }

  let exact = false;
  if (asset) {
    const upper = asset.toUpperCase();
    const exactCheck = byName || await db
      .prepare(`SELECT 1 FROM dispenses WHERE asset = ? LIMIT 1`)
      .bind(upper)
      .first();
    exact = Boolean(exactCheck);
    if (exact) {
      conditions.push(`e.asset = ?`);
      binds.push(upper);
    } else {
      conditions.push(`e.asset LIKE ?`);
      binds.push(`%${asset}%`);
    }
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
        `e.asset IN (SELECT asset FROM tag_assets WHERE tag_id = ?)`
      );
      binds.push(tagRow.id);
      tagId = tagRow.id;
    } else {
      return Response.json(
        { dispenses: [], total: 0, limit, offset },
        { headers: { "Cache-Control": cacheControl(url, 30) } }
      );
    }
  }

  const columns = `e.tx_hash, e.dispense_index, e.dispenser_tx_hash,
                      e.source, e.destination, e.asset, ds_ln.asset_longname,
                      e.dispense_quantity, e.btc_amount, e.execution_price AS price,
                      e.quote_volume, e.payment_asset_count,
                      e.block_index, e.block_time,
                      ${collectionColumns("e.asset")}`;
  const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";
  const joinClause = ` LEFT JOIN dispenser_stats ds_ln ON e.asset = ds_ln.asset`;

  const sort = url.searchParams.get("sort");
  // One asset's own sales are indexed by time. By block, the whole ledger is read to find them.
  let orderClause = exact ? "ORDER BY e.block_time DESC, e.block_index DESC, e.id DESC" : "ORDER BY e.block_index DESC, e.id DESC";
  if (sort === "price") orderClause = "ORDER BY e.execution_price ASC";
  else if (sort === "price_desc") orderClause = "ORDER BY e.execution_price DESC";
  else if (sort === "time") orderClause = "ORDER BY e.block_index ASC";
  else if (sort === "time_desc") orderClause = "ORDER BY e.block_index DESC";

  const dataQuery = `SELECT ${columns}
    FROM (SELECT e.id FROM dispenses e${whereClause} ${orderClause} LIMIT ? OFFSET ?) page
    CROSS JOIN dispenses e ON e.id = page.id${joinClause} ${orderClause}`;
  const countQuery = `SELECT COUNT(*) as total FROM dispenses e${whereClause}`;

  const dataStmt = db.prepare(dataQuery).bind(...binds, limit, offset);

  // `count=0` opts out of the exact total, the same trade as /orders/latest.
  //
  // COUNT(*) here is O(matching rows) and no index removes that: every dispense
  // with a quantity, filtered through the hidden-asset subquery, measured at
  // 414,659 rows a run to produce a single number.
  //
  // The homepage's Recent Activity card asks for four rows and renders no
  // pagination, so it was paying all of that for a total it destructs away.
  // /explore/dispensers does page and still needs it, so the exact count stays
  // the default and the caller that does not want it says so.
  const wantTotal = url.searchParams.get("count") !== "0";

  let dataResult: D1Result;
  let total: number | null = null;

  if (wantTotal) {
    const countStmt = binds.length > 0
      ? db.prepare(countQuery).bind(...binds)
      : db.prepare(countQuery);
    if (asset) {
      const [data, countResult] = await db.batch([dataStmt, countStmt]);
      dataResult = data;
      total = (countResult.results[0] as { total: number })?.total ?? 0;
    } else {
      // The same total for every page of the list, so it is counted once.
      [dataResult, total] = await Promise.all([
        dataStmt.all(),
        cachedCount(db, `dispenses/${includeHiddenDispenses ? 1 : 0}/${tagId ?? "-"}`, countStmt),
      ]);
    }
  } else {
    dataResult = await dataStmt.all();
  }

  return Response.json(
    { dispenses: dataResult.results, total, limit, offset },
    { headers: { "Cache-Control": listCacheControl(url, 30) } }
  );
}
