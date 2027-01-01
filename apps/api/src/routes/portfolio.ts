import { API_TIMEOUT_MS } from "../lib/constants";
import { cacheControl } from "../utils/cache";
import { discard } from "../lib/net";
import { observeProtocolHeaders, throwIfProtocolBlocking } from "../lib/protocol-status";
import { logError } from "../lib/log";
import { isValidBitcoinAddress } from "../utils/params";

const BALANCE_CACHE_TTL = 300; // 5 minutes in seconds (short enough to reflect recent trades)

interface Balance {
  asset: string;
  quantity_normalized: string;
}

interface CounterpartyBalanceResponse {
  result: Balance[];
  next_cursor: string | number | null;
}

/**
 * Fetch all assets with a positive balance for an address.
 * Non-empty results are cached at the edge briefly to collapse repeat polls
 * without pinning stale or empty balances across trades.
 */
async function fetchBalances(
  apiBase: string,
  address: string
): Promise<string[]> {
  // Check edge cache first (must use a real zone hostname for caches.default)
  const cache = caches.default;
  const cacheKey = new Request(
    `https://api.xcpdex.com/__cache/balances/${encodeURIComponent(address)}`,
    { method: "GET" }
  );
  const cached = await cache.match(cacheKey);
  if (cached) {
    return await cached.json();
  }

  // Fetch from Counterparty API with full pagination
  const assets: string[] = [];
  let cursor: string | null = null;

  for (let page = 0; page < 50; page++) {
    const url = new URL(`${apiBase}/addresses/${address}/balances`);
    url.searchParams.set("verbose", "true");
    url.searchParams.set("limit", "200");
    if (cursor) url.searchParams.set("cursor", cursor);

    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    observeProtocolHeaders(res);
    if (!res.ok) {
      await throwIfProtocolBlocking(res);
      await discard(res);
      throw new Error(`Counterparty API error: ${res.status}`);
    }

    const data: CounterpartyBalanceResponse = await res.json();

    if (!data.result || !Array.isArray(data.result)) break;

    for (const b of data.result) {
      if (parseFloat(b.quantity_normalized) > 0) {
        assets.push(b.asset);
      }
    }

    cursor = data.next_cursor != null ? String(data.next_cursor) : null;
    if (!cursor || data.result.length === 0) break;
  }

  // Store non-empty balances in edge cache; avoid pinning empty [] results
  // after a user has just received or purchased an asset.
  if (assets.length > 0) {
    await cache
      .put(
        cacheKey,
        new Response(JSON.stringify(assets), {
          headers: { "Cache-Control": `public, max-age=${BALANCE_CACHE_TTL}` },
        })
      )
      .catch(() => undefined);
  }

  return assets;
}

export async function handlePortfolioBids(
  request: Request,
  db: D1Database,
  apiBase: string,
  address: string
): Promise<Response> {
  if (!isValidBitcoinAddress(address)) {
    return Response.json({ error: "Invalid Bitcoin address" }, { status: 400 });
  }

  let assets: string[];
  try {
    assets = await fetchBalances(apiBase, address);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logError("BALANCE_FETCH_FAILED", { error: msg });
    return Response.json(
      { error: `Failed to fetch balances: ${msg}` },
      { status: 502 }
    );
  }

  if (assets.length === 0) {
    return Response.json({ address, asset_count: 0, bids: [] });
  }

  // Query in chunks of 79 (D1 limit ~100 params, 1 used for source exclusion)
  const allBids: Record<string, unknown>[] = [];
  for (let i = 0; i < assets.length; i += 79) {
    const chunk = assets.slice(i, i + 79);
    const placeholders = chunk.map(() => "?").join(",");
    const result = await db
      .prepare(
        `SELECT pair, base_asset, quote_asset, price, amount, source,
                block_time, tx_hash, expire_index
         FROM orders
         WHERE status = 'open'
           AND side = 'bid'
           AND base_asset IN (${placeholders})
           AND source != ?
         ORDER BY base_asset, price DESC`
      )
      .bind(...chunk, address)
      .all();
    allBids.push(...result.results);
  }

  return Response.json(
    { address, asset_count: assets.length, bids: allBids },
    { headers: { "Cache-Control": cacheControl(new URL(request.url), 60) } }
  );
}

/** Names bound per statement, as one JSON array: a wallet can hold well over a thousand. */
const VALUES_CHUNK = 500;

/**
 * What everything an address holds last went for, and the cheapest it can be
 * had for now. Looked up by key for each thing held, so a wallet costs a few
 * rows per token rather than a pass over every market.
 */
export async function handlePortfolioValues(
  request: Request,
  db: D1Database,
  apiBase: string,
  address: string
): Promise<Response> {
  if (!isValidBitcoinAddress(address)) {
    return Response.json({ error: "Invalid Bitcoin address" }, { status: 400 });
  }

  let assets: string[];
  try {
    assets = [...new Set(await fetchBalances(apiBase, address))];
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logError("BALANCE_FETCH_FAILED", { error: msg });
    return Response.json({ error: `Failed to fetch balances: ${msg}` }, { status: 502 });
  }

  const values: Record<string, unknown>[] = [];
  for (let i = 0; i < assets.length; i += VALUES_CHUNK) {
    const result = await db
      .prepare(
        `SELECT held.value AS asset,
                x.last_price AS xcp_price, x.last_trade_time AS xcp_time,
                b.last_price AS btc_price, b.last_trade_time AS btc_time,
                d.last_dispense_price AS dispense_price, d.last_dispense_time AS dispense_time,
                CASE WHEN d.active_dispensers > 0 THEN d.cheapest_price END AS dispenser_floor,
                (SELECT MIN(o.price) FROM orders o
                  WHERE o.pair = held.value || '_XCP' AND o.status = 'open' AND o.side = 'ask') AS order_floor,
                MAX(COALESCE(x.hidden, 0), COALESCE(d.hidden, 0)) AS hidden
         FROM json_each(?) held
         LEFT JOIN pair_stats x ON x.pair = held.value || '_XCP'
         LEFT JOIN pair_stats b ON b.pair = held.value || '_BTC'
         LEFT JOIN dispenser_stats d ON d.asset = held.value`
      )
      .bind(JSON.stringify(assets.slice(i, i + VALUES_CHUNK)))
      .all<Record<string, unknown>>();
    values.push(...result.results.filter((r) => r.xcp_price ?? r.btc_price ?? r.dispense_price ?? r.dispenser_floor ?? r.order_floor));
  }

  return Response.json(
    { address, asset_count: assets.length, values },
    { headers: { "Cache-Control": cacheControl(new URL(request.url), 60) } }
  );
}

export async function handlePortfolioDispensers(
  request: Request,
  db: D1Database,
  address: string
): Promise<Response> {
  if (!isValidBitcoinAddress(address)) {
    return Response.json({ error: "Invalid Bitcoin address" }, { status: 400 });
  }

  const result = await db
    .prepare(
      `SELECT tx_hash, asset, source, give_quantity, give_remaining,
              satoshi_price, price, status, dispense_count, block_time
       FROM dispensers
       WHERE source = ? AND status < 10
       ORDER BY block_time DESC`
    )
    .bind(address)
    .all();

  return Response.json(
    { address, dispensers: result.results },
    { headers: { "Cache-Control": cacheControl(new URL(request.url), 60) } }
  );
}

export async function handlePortfolioOrders(
  request: Request,
  db: D1Database,
  address: string
): Promise<Response> {
  if (!isValidBitcoinAddress(address)) {
    return Response.json({ error: "Invalid Bitcoin address" }, { status: 400 });
  }

  const result = await db
    .prepare(
      `SELECT pair, base_asset, quote_asset, side, price, amount,
              give_remaining, get_remaining, remaining,
              block_time, tx_hash, expire_index, status
       FROM orders
       WHERE source = ? AND status = 'open'
       ORDER BY block_time DESC`
    )
    .bind(address)
    .all();

  return Response.json(
    { address, orders: result.results },
    { headers: { "Cache-Control": cacheControl(new URL(request.url), 60) } }
  );
}
