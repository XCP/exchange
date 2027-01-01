import { freshCounterpartyUrl } from "./fresh-read";
import { API_TIMEOUT_MS, MAX_PAGINATION_PAGES } from "./constants";
import {
  CounterpartyProtocolError,
  getUpstreamProtocolStatus,
  isProtocolBlockingResponse,
  observeProtocolHeaders,
  throwIfProtocolBlocking,
  type CounterpartyProtocolStatus,
  type UpstreamProtocolObservation,
} from "./protocol-status";

export {
  CounterpartyProtocolError,
  getUpstreamProtocolStatus,
  isProtocolBlockingResponse,
  observeProtocolHeaders,
  type CounterpartyProtocolStatus,
  type UpstreamProtocolObservation,
};

/** The longest we will wait on a node that asked us to come back later. */
const MAX_RETRY_DELAY_MS = 10_000;

/** The same page with half the rows, when the node says it was too large to send; null when that is not why. */
async function smallerPage(url: string, response: Response): Promise<string | null> {
  if (response.status !== 422) return null;
  const page = new URL(url);
  const limit = Number(page.searchParams.get("limit"));
  if (!Number.isSafeInteger(limit) || limit <= 1) return null;
  const problem = await response.json<{ error?: string }>().catch(() => null);
  if (problem?.error !== "response_too_large") return null;
  page.searchParams.set("limit", String(Math.floor(limit / 2)));
  return page.toString();
}

async function fetchWithRetry(
  url: string,
  retries: number = 2,
  backoffMs: number = 1000
): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(freshCounterpartyUrl(url), { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    observeProtocolHeaders(res);
    if (res.ok) return res;

    // A protocol-compatibility 503 (incompatible/unknown) will not clear on
    // immediate retry; cancel the body and fail fast so we do not burn slots.
    await throwIfProtocolBlocking(res);

    // Asset descriptions can carry a whole picture, so a full page of rows can
    // pass the node's size limit. Fewer rows from the same cursor fit.
    const smaller = await smallerPage(url, res);
    if (smaller) {
      url = smaller;
      attempt = -1;
      continue;
    }

    // 429 is the one status this loop used to treat as fatal, which is exactly
    // backwards: it is the node asking to be retried, and it is what a public
    // Counterparty node returns under load. Everything below 500 that is not a
    // 429 really is final.
    const retryable = res.status === 429 || res.status >= 500;
    const retryAfter = Number.parseInt(res.headers.get("retry-after") ?? "", 10);

    // The body is dead weight from here on, and a Worker holds only six
    // outbound connections. Leaking one per attempt meant a flapping node cost
    // three slots per call and held them across both sleeps below.
    if (!res.bodyUsed) await res.body?.cancel().catch(() => undefined);

    if (!retryable || attempt === retries) {
      throw new Error(`Counterparty API error: ${res.status} ${res.statusText}`);
    }

    // Honour the node's own number when it gives one; fall back to the linear
    // backoff this loop already used.
    const requested =
      Number.isSafeInteger(retryAfter) && retryAfter >= 0
        ? retryAfter * 1000
        : backoffMs * (attempt + 1);
    await new Promise((r) => setTimeout(r, Math.min(requested, MAX_RETRY_DELAY_MS)));
  }
  throw new Error("Unreachable");
}

export interface OrderMatch {
  id: string;
  tx0_hash: string;
  tx1_hash: string;
  tx0_address: string;
  tx1_address: string;
  forward_asset: string;
  backward_asset: string;
  forward_quantity: number;
  backward_quantity: number;
  forward_quantity_normalized: string;
  backward_quantity_normalized: string;
  block_index: number;
  block_time: number;
  status: string;
}

export interface Order {
  tx_hash: string;
  tx_index: number;
  source: string;
  give_asset: string;
  give_quantity: number;
  give_remaining: number;
  get_asset: string;
  get_quantity: number;
  get_remaining: number;
  expiration: number;
  expire_index: number | null;
  block_index: number;
  block_time: number;
  status: string;
  give_asset_info?: { divisible: boolean };
  get_asset_info?: { divisible: boolean };
  give_quantity_normalized: string;
  get_quantity_normalized: string;
  give_remaining_normalized: string;
  get_remaining_normalized: string;
}

export interface CounterpartyDispense {
  tx_hash: string;
  dispense_index: number;
  dispenser_tx_hash: string;
  source: string;
  destination: string;
  asset: string;
  dispense_quantity: number;
  dispense_quantity_normalized: string;
  btc_amount: number;
  btc_amount_normalized: string;
  block_index: number;
  block_time: number;
}

export interface CounterpartyDispenser {
  tx_hash: string;
  tx_index: number;
  source: string;
  asset: string;
  give_quantity: number;
  give_quantity_normalized: string;
  escrow_quantity: number;
  escrow_quantity_normalized: string;
  give_remaining: number;
  give_remaining_normalized: string;
  satoshirate: number;
  satoshirate_normalized: string;
  satoshi_price: number;
  price: number;
  price_normalized: string;
  status: number;
  dispense_count: number;
  block_index: number;
  block_time: number;
  oracle_address: string | null;
}

interface CounterpartyApiResponse<T> {
  result: T[];
  next_cursor: number | null;
  result_count: number;
}

export async function fetchOrderMatches(
  apiBase: string,
  cursor?: string | null,
  limit: number = 200
): Promise<{ matches: OrderMatch[]; nextCursor: string | null }> {
  const url = new URL(`${apiBase}/order_matches`);
  url.searchParams.set("status", "completed");
  url.searchParams.set("verbose", "true");
  url.searchParams.set("limit", String(limit));
  if (cursor) {
    url.searchParams.set("cursor", cursor);
  }

  const res = await fetchWithRetry(url.toString());
  const data: CounterpartyApiResponse<OrderMatch> = await res.json();
  return {
    matches: data.result,
    nextCursor: data.next_cursor != null ? String(data.next_cursor) : null,
  };
}

/**
 * One completed match, looked up through the later of its two orders. Null when
 * the node does not report it as completed.
 */
export async function fetchCompletedOrderMatch(
  apiBase: string,
  matchId: string
): Promise<OrderMatch | null> {
  const orderHash = matchId.split("_")[1];
  if (!orderHash) return null;
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGINATION_PAGES; page++) {
    const url = new URL(`${apiBase}/orders/${orderHash}/matches`);
    url.searchParams.set("status", "completed");
    url.searchParams.set("verbose", "true");
    url.searchParams.set("limit", "200");
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await fetchWithRetry(url.toString());
    const data: CounterpartyApiResponse<OrderMatch> = await res.json();
    const match = data.result.find((row) => row.id === matchId && row.status === "completed");
    if (match) return match;
    if (data.next_cursor == null || data.result.length === 0) return null;
    cursor = String(data.next_cursor);
  }
  return null;
}

export async function fetchDispenses(
  apiBase: string,
  cursor?: string | null,
  limit: number = 200
): Promise<{ dispenses: CounterpartyDispense[]; nextCursor: string | null }> {
  const url = new URL(`${apiBase}/dispenses`);
  url.searchParams.set("verbose", "true");
  url.searchParams.set("limit", String(limit));
  if (cursor) {
    url.searchParams.set("cursor", cursor);
  }

  const res = await fetchWithRetry(url.toString());
  const data: CounterpartyApiResponse<CounterpartyDispense> = await res.json();
  return {
    dispenses: data.result,
    nextCursor: data.next_cursor != null ? String(data.next_cursor) : null,
  };
}

export async function fetchDispensers(
  apiBase: string,
  status: number | null = 0,
  cursor?: string | null,
  limit: number = 200
): Promise<{ dispensers: CounterpartyDispenser[]; nextCursor: string | null }> {
  const url = new URL(`${apiBase}/dispensers`);
  if (status != null) url.searchParams.set("status", String(status));
  url.searchParams.set("verbose", "true");
  url.searchParams.set("limit", String(limit));
  if (cursor) {
    url.searchParams.set("cursor", cursor);
  }

  const res = await fetchWithRetry(url.toString());
  const data: CounterpartyApiResponse<CounterpartyDispenser> = await res.json();
  return {
    dispensers: data.result,
    nextCursor: data.next_cursor != null ? String(data.next_cursor) : null,
  };
}

export async function fetchOrderByHash(
  apiBase: string,
  txHash: string
): Promise<Order | null> {
  try {
    const res = await fetchWithRetry(`${apiBase}/orders/${txHash}?verbose=true`);
    const data: { result: Order } = await res.json();
    return data.result ?? null;
  } catch (error) {
    if (error instanceof CounterpartyProtocolError) throw error;
    return null;
  }
}

export async function fetchOrders(
  apiBase: string,
  status: string = "open",
  cursor?: string | null,
  limit: number = 200
): Promise<{ orders: Order[]; nextCursor: string | null }> {
  const url = new URL(`${apiBase}/orders`);
  url.searchParams.set("status", status);
  url.searchParams.set("verbose", "true");
  url.searchParams.set("limit", String(limit));
  if (cursor) {
    url.searchParams.set("cursor", cursor);
  }

  const res = await fetchWithRetry(url.toString());
  const data: CounterpartyApiResponse<Order> = await res.json();
  return {
    orders: data.result,
    nextCursor: data.next_cursor != null ? String(data.next_cursor) : null,
  };
}
