import { LOCK_TIMEOUT_SECONDS } from "../lib/constants";

/** Single advisory writer lease shared by cron, syncBlocks, and mutating admin
 * endpoints so manual rebuilds and scheduled ticks never race on cursors,
 * tables, or reorg undo state. */
export const WRITER_LOCK_KEY = "sync_lock";

export interface LeaseHandle {
  key: string;
  token: string;
  release(): Promise<void>;
}

function makeLeaseToken(now: number): string {
  const nonce =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  // Leading integer timestamp lets SQLite evaluate `CAST(value AS INTEGER)`
  // cleanly for expiry checks while the unique suffix guarantees two holders
  // acquiring within the same second never collide on owner-verified release.
  return `${now}:${nonce}`;
}

/**
 * Acquire an owner-verified advisory lease in `indexer_state`.
 * Returns `null` if an unexpired lease is already held by another writer.
 */
export async function acquireLease(
  db: D1Database,
  key: string = WRITER_LOCK_KEY,
  ttlSeconds: number = LOCK_TIMEOUT_SECONDS,
  now: number = Math.floor(Date.now() / 1000),
): Promise<LeaseHandle | null> {
  const token = makeLeaseToken(now);
  const result = await db
    .prepare(
      `INSERT INTO indexer_state (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value
       WHERE CAST(value AS INTEGER) < ?`
    )
    .bind(key, token, now - ttlSeconds)
    .run();
  if ((result.meta.changes ?? 0) === 0) return null;

  let released = false;
  return {
    key,
    token,
    async release() {
      if (released) return;
      released = true;
      await db
        .prepare(`DELETE FROM indexer_state WHERE key = ? AND value = ?`)
        .bind(key, token)
        .run();
    },
  };
}

/** Run `fn` while holding the shared writer lease, always releasing ONLY our
 * own token in `finally`. */
export async function withLease<T>(
  db: D1Database,
  fn: () => Promise<T>,
  options: { key?: string; ttlSeconds?: number; now?: number } = {},
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  const lease = await acquireLease(
    db,
    options.key ?? WRITER_LOCK_KEY,
    options.ttlSeconds ?? LOCK_TIMEOUT_SECONDS,
    options.now ?? Math.floor(Date.now() / 1000),
  );
  if (!lease) return { acquired: false };
  try {
    return { acquired: true, value: await fn() };
  } finally {
    await lease.release();
  }
}
