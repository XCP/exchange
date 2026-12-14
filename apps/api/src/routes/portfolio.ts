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
