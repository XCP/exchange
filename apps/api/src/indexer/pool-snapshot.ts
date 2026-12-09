import { readCounterpartyPage } from "../lib/fresh-read";
import { API_TIMEOUT_MS } from "../lib/constants";
import { batchExec } from "../lib/batch";
import { buildPoolSnapshotStmt, refreshPoolAggregates } from "./pools";
import { writeWithUndo } from "./reorg-undo";
import { deleteState, getState, setState } from "./state";

interface CounterpartyPoolResponse {
  result: Record<string, unknown>[];
  next_cursor: number | null;
}

async function fetchPoolsPage(
  apiBase: string,
  cursor: string | null,
  limit: number
): Promise<CounterpartyPoolResponse> {
  const url = new URL(`${apiBase}/pools`);
  url.searchParams.set("verbose", "true");
  url.searchParams.set("limit", String(limit));
  if (cursor) url.searchParams.set("cursor", cursor);

  return readCounterpartyPage<CounterpartyPoolResponse>(url, { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
}

export async function syncPools(
  db: D1Database,
  apiBase: string,
  maxPages: number = 10,
  startCursor: string | null = null,
  options: { undoBlock?: number } = {}
): Promise<{ synced: number; pages: number; next_cursor: string | null }> {
  const now = Math.floor(Date.now() / 1000);
  const limit = 8;
  let cursor: string | null = startCursor ?? await getState(db, "pool_snapshot_cursor");
  let synced = 0;
  let pages = 0;
  const affected = new Set<string>();

  while (pages < maxPages) {
    const data = await fetchPoolsPage(apiBase, cursor, limit);
    pages++;

    const stmts = data.result
      .map((pool) => buildPoolSnapshotStmt(pool, now))
      .filter((pool): pool is NonNullable<typeof pool> => pool != null);

    const prepared = stmts.map((pool) => {
      affected.add(pool.lpAsset);
      return pool.stmt(db);
    });
    if (options.undoBlock != null) {
      await writeWithUndo(
        db,
        prepared.map((statement) => ({ block: options.undoBlock, statement }))
      );
    } else {
      await batchExec(db, prepared);
    }

    synced += stmts.length;
    if (data.next_cursor == null || data.result.length === 0) {
      cursor = null;
      await deleteState(db, "pool_snapshot_cursor");
      break;
    }
    cursor = String(data.next_cursor);
    await setState(db, "pool_snapshot_cursor", cursor);
  }

  for (const lpAsset of affected) {
    await refreshPoolAggregates(db, lpAsset);
  }

  return { synced, pages, next_cursor: cursor };
}
