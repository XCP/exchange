import { observeProtocolHeaders, throwIfProtocolBlocking } from "./protocol-status";

/** Core caches by URL across rollbacks. Its scalar arguments and verbose
 * enrichment use the first value; the second value only changes the cache key.
 * Keep pagination, limits and enrichment identical on every attempt. */
export function freshCounterpartyUrl(input: string): string {
  const url = new URL(input);
  const verbose = url.searchParams.get("verbose") ?? "false";
  url.searchParams.delete("verbose");
  url.searchParams.append("verbose", verbose);
  url.searchParams.append("verbose", crypto.randomUUID());
  return url.toString();
}

/** Read a paginated Core endpoint, preserving the cursor and enrichment when Core limits the response size. */
export async function readCounterpartyPage<T>(input: URL, init?: Pick<RequestInit, "headers" | "signal">): Promise<T> {
  const url = new URL(input);
  for (;;) {
    const response = await fetch(freshCounterpartyUrl(url.href), init);
    observeProtocolHeaders(response);
    if (response.ok) return response.json<T>();
    await throwIfProtocolBlocking(response);
    if (response.status !== 422) throw new Error(`CP API ${response.status}: ${await response.text()}`);

    const problem = await response.json<{ error?: string; message?: string }>();
    const limit = Number(url.searchParams.get("limit"));
    if (problem.error !== "response_too_large" || !Number.isSafeInteger(limit) || limit <= 1) {
      throw new Error(`CP API 422: ${problem.message ?? problem.error ?? "invalid request"}`);
    }
    url.searchParams.set("limit", String(Math.floor(limit / 2)));
  }
}
