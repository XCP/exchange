import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fetchOrderByHash, fetchOrderMatches } from "../src/lib/counterparty";
import { readCounterpartyPage } from "../src/lib/fresh-read";
import {
  CounterpartyProtocolError,
  getUpstreamProtocolStatus,
  isProtocolBlockingResponse,
  observeProtocolHeaders,
  resetUpstreamProtocolStatus,
} from "../src/lib/protocol-status";
import { syncBlocks } from "../src/indexer/sync-block";

const API = "https://example.invalid/v2";

interface Attempt {
  status: number;
  headers?: Record<string, string>;
  body?: unknown;
}

function stubFetch(attempts: Attempt[]) {
  const real = globalThis.fetch;
  const cancelled: number[] = [];
  let call = 0;

  globalThis.fetch = (async () => {
    const attempt = attempts[Math.min(call, attempts.length - 1)]!;
    const index = call;
    call += 1;
    const body = JSON.stringify(attempt.body ?? { result: [], next_cursor: null });
    const response = new Response(body, {
      status: attempt.status,
      headers: { "content-type": "application/json", ...(attempt.headers ?? {}) },
    });
    const originalCancel = response.body?.cancel.bind(response.body);
    if (response.body) {
      Object.defineProperty(response.body, "cancel", {
        value: async (reason?: unknown) => {
          cancelled.push(index);
          return originalCancel?.(reason);
        },
        configurable: true,
      });
    }
    return response;
  }) as typeof globalThis.fetch;

  return {
    cancelled,
    calls: () => call,
    restore: () => {
      globalThis.fetch = real;
    },
  };
}

function captureConsole() {
  const realLog = console.log;
  const realError = console.error;
  const logs: string[] = [];
  const errors: string[] = [];
  console.log = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  return {
    logs,
    errors,
    restore: () => {
      console.log = realLog;
      console.error = realError;
    },
  };
}

test("isProtocolBlockingResponse matches only 503 with incompatible or unknown", () => {
  assert.equal(
    isProtocolBlockingResponse(
      new Response(null, {
        status: 503,
        headers: { "X-COUNTERPARTY-PROTOCOL-STATUS": "incompatible" },
      })
    ),
    true
  );
  assert.equal(
    isProtocolBlockingResponse(
      new Response(null, {
        status: 503,
        headers: { "X-COUNTERPARTY-PROTOCOL-STATUS": "unknown" },
      })
    ),
    true
  );
  for (const status of ["compatible", "upgrade_pending", "stale", "bypassed"]) {
    assert.equal(
      isProtocolBlockingResponse(
        new Response(null, {
          status: 503,
          headers: { "X-COUNTERPARTY-PROTOCOL-STATUS": status },
        })
      ),
      false,
      `503 + ${status} should not be blocking`
    );
  }
  assert.equal(isProtocolBlockingResponse(new Response(null, { status: 503 })), false);
  assert.equal(
    isProtocolBlockingResponse(
      new Response(null, {
        status: 200,
        headers: { "X-COUNTERPARTY-PROTOCOL-STATUS": "incompatible" },
      })
    ),
    false
  );
});

test("503 + incompatible + required version fails fast with 1 fetch call and throws CounterpartyProtocolError", async () => {
  resetUpstreamProtocolStatus();
  const stub = stubFetch([
    {
      status: 503,
      headers: {
        "X-COUNTERPARTY-PROTOCOL-STATUS": "incompatible",
        "X-COUNTERPARTY-REQUIRED-VERSION": "11.7.0",
      },
      body: { error: "protocol_upgrade_required" },
    },
    { status: 200 },
  ]);
  const logs = captureConsole();
  try {
    let caught: unknown;
    try {
      await fetchOrderMatches(API);
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof CounterpartyProtocolError);
    const err = caught as CounterpartyProtocolError;
    assert.equal(err.httpStatus, 503);
    assert.equal(err.protocolStatus, "incompatible");
    assert.equal(err.requiredVersion, "11.7.0");
    assert.equal(stub.calls(), 1, "blocking 503 must not be retried");
    assert.deepEqual(stub.cancelled, [0], "response body must be cancelled");

    const observed = getUpstreamProtocolStatus();
    assert.ok(observed !== null);
    assert.equal(observed!.status, "incompatible");
    assert.equal(observed!.requiredVersion, "11.7.0");
    assert.ok(!Number.isNaN(Date.parse(observed!.observedAt)));
    assert.equal(logs.errors.length, 1);
  } finally {
    logs.restore();
    stub.restore();
    resetUpstreamProtocolStatus();
  }
});

test("503 + unknown fails fast with 1 fetch call and throws CounterpartyProtocolError", async () => {
  resetUpstreamProtocolStatus();
  const stub = stubFetch([
    {
      status: 503,
      headers: {
        "X-COUNTERPARTY-PROTOCOL-STATUS": "unknown",
      },
      body: { error: "protocol_status_unknown" },
    },
    { status: 200 },
  ]);
  const logs = captureConsole();
  try {
    let caught: unknown;
    try {
      await fetchOrderMatches(API);
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof CounterpartyProtocolError);
    const err = caught as CounterpartyProtocolError;
    assert.equal(err.httpStatus, 503);
    assert.equal(err.protocolStatus, "unknown");
    assert.equal(err.requiredVersion, null);
    assert.equal(stub.calls(), 1, "blocking unknown 503 must not be retried");
    assert.deepEqual(stub.cancelled, [0]);
  } finally {
    logs.restore();
    stub.restore();
    resetUpstreamProtocolStatus();
  }
});

test("ordinary 503 without blocking protocol header still retries as before", async () => {
  resetUpstreamProtocolStatus();
  const stub = stubFetch([
    { status: 503, headers: { "retry-after": "0" } },
    { status: 200, body: { result: [], next_cursor: null } },
  ]);
  try {
    const out = await fetchOrderMatches(API);
    assert.deepEqual(out, { matches: [], nextCursor: null });
    assert.equal(stub.calls(), 2, "ordinary 503 must still retry");
    assert.deepEqual(stub.cancelled, [0]);
  } finally {
    stub.restore();
    resetUpstreamProtocolStatus();
  }
});

test("200 + upgrade_pending succeeds, records getUpstreamProtocolStatus(), and logs once per transition", async () => {
  resetUpstreamProtocolStatus();
  const stub = stubFetch([
    {
      status: 200,
      headers: {
        "X-COUNTERPARTY-PROTOCOL-STATUS": "upgrade_pending",
        "X-COUNTERPARTY-REQUIRED-VERSION": "11.7.0",
      },
      body: { result: [], next_cursor: null },
    },
    {
      status: 200,
      headers: {
        "X-COUNTERPARTY-PROTOCOL-STATUS": "upgrade_pending",
        "X-COUNTERPARTY-REQUIRED-VERSION": "11.7.0",
      },
      body: { result: [], next_cursor: null },
    },
    {
      status: 200,
      headers: {
        "X-COUNTERPARTY-PROTOCOL-STATUS": "compatible",
      },
      body: { result: [], next_cursor: null },
    },
  ]);
  const logs = captureConsole();
  try {
    const first = await fetchOrderMatches(API);
    assert.deepEqual(first, { matches: [], nextCursor: null });
    const observed1 = getUpstreamProtocolStatus();
    assert.ok(observed1 !== null);
    assert.equal(observed1!.status, "upgrade_pending");
    assert.equal(observed1!.requiredVersion, "11.7.0");
    assert.equal(logs.logs.length, 1, "first non-compatible status logs once");

    // Repeated identical status does not log again.
    await fetchOrderMatches(API);
    assert.equal(logs.logs.length, 1, "repeated status must not re-log");

    // Transition back to compatible updates state silently.
    await fetchOrderMatches(API);
    const observed3 = getUpstreamProtocolStatus();
    assert.ok(observed3 !== null);
    assert.equal(observed3!.status, "compatible");
    assert.equal(observed3!.requiredVersion, null);
    assert.equal(logs.logs.length, 1, "compatible status must not log");
  } finally {
    logs.restore();
    stub.restore();
    resetUpstreamProtocolStatus();
  }
});

test("fetchOrderByHash and readCounterpartyPage propagate CounterpartyProtocolError immediately", async () => {
  resetUpstreamProtocolStatus();
  const stub = stubFetch([
    {
      status: 503,
      headers: {
        "X-COUNTERPARTY-PROTOCOL-STATUS": "incompatible",
        "X-COUNTERPARTY-REQUIRED-VERSION": "11.7.0",
      },
    },
  ]);
  const logs = captureConsole();
  try {
    let caught1: unknown;
    try {
      await fetchOrderByHash(API, "abc123");
    } catch (error) {
      caught1 = error;
    }
    assert.ok(caught1 instanceof CounterpartyProtocolError);
    assert.equal((caught1 as CounterpartyProtocolError).protocolStatus, "incompatible");
    assert.equal((caught1 as CounterpartyProtocolError).requiredVersion, "11.7.0");
    assert.equal(stub.calls(), 1);

    let caught2: unknown;
    try {
      await readCounterpartyPage(new URL(`${API}/assets?limit=10`));
    } catch (error) {
      caught2 = error;
    }
    assert.ok(caught2 instanceof CounterpartyProtocolError);
    assert.equal((caught2 as CounterpartyProtocolError).protocolStatus, "incompatible");
    assert.equal(stub.calls(), 2);
  } finally {
    logs.restore();
    stub.restore();
    resetUpstreamProtocolStatus();
  }
});

test("syncBlocks throws CounterpartyProtocolError immediately on blocking 503", async () => {
  resetUpstreamProtocolStatus();
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort()) {
    try {
      sqlite.exec(readFileSync(`migrations/${file}`, "utf8"));
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "duplicate column name: reserve_a_before") {
        throw error;
      }
    }
  }
  sqlite.exec("INSERT OR REPLACE INTO indexer_state(key, value) VALUES ('indexer_mode', 'FOLLOWING')");

  class Statement {
    values: unknown[] = [];
    constructor(readonly sql: string) {}
    bind(...values: unknown[]) {
      this.values = values;
      return this;
    }
    async all() {
      return { results: sqlite.prepare(this.sql).all(...(this.values as never[])) };
    }
    async first() {
      return sqlite.prepare(this.sql).get(...(this.values as never[])) ?? null;
    }
    async run() {
      const res = sqlite.prepare(this.sql).run(...(this.values as never[]));
      return { success: true, meta: { changes: Number(res.changes) }, results: [] };
    }
  }

  const db = {
    prepare: (sql: string) => new Statement(sql),
    async batch(stmts: Statement[]) {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
  } as unknown as D1Database;

  const stub = stubFetch([
    {
      status: 503,
      headers: {
        "X-COUNTERPARTY-PROTOCOL-STATUS": "incompatible",
        "X-COUNTERPARTY-REQUIRED-VERSION": "11.7.0",
      },
    },
  ]);
  const logs = captureConsole();
  try {
    let caught: unknown;
    try {
      await syncBlocks(db, API, 1, { lockHeld: true });
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof CounterpartyProtocolError);
    assert.equal((caught as CounterpartyProtocolError).httpStatus, 503);
    assert.equal((caught as CounterpartyProtocolError).protocolStatus, "incompatible");
    assert.equal((caught as CounterpartyProtocolError).requiredVersion, "11.7.0");
    assert.equal(stub.calls(), 1);
    assert.deepEqual(stub.cancelled, [0]);
  } finally {
    logs.restore();
    stub.restore();
    sqlite.close();
    resetUpstreamProtocolStatus();
  }
});

test("observeProtocolHeaders parses all valid statuses and ignores unknown headers", () => {
  resetUpstreamProtocolStatus();
  const logs = captureConsole();
  try {
    assert.equal(observeProtocolHeaders(new Response(null, { status: 200 })), null);
    assert.equal(getUpstreamProtocolStatus(), null);

    assert.equal(
      observeProtocolHeaders(
        new Response(null, {
          status: 200,
          headers: { "X-COUNTERPARTY-PROTOCOL-STATUS": "bogus_value" },
        })
      ),
      null
    );
    assert.equal(getUpstreamProtocolStatus(), null);

    for (const status of [
      "compatible",
      "upgrade_pending",
      "incompatible",
      "unknown",
      "stale",
      "bypassed",
    ] as const) {
      const obs = observeProtocolHeaders(
        new Response(null, {
          status: 200,
          headers: { "X-COUNTERPARTY-PROTOCOL-STATUS": status },
        })
      );
      assert.ok(obs !== null);
      assert.equal(obs!.status, status);
      assert.equal(getUpstreamProtocolStatus()?.status, status);
    }
  } finally {
    logs.restore();
    resetUpstreamProtocolStatus();
  }
});
