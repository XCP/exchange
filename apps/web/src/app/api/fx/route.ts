import { parseFxTable } from '@/lib/display-format'

const FX_EDGE_CACHE_KEY = 'https://xcpdex.com/__cache/fx/v1'
const FX_CACHE_CONTROL = 'public, max-age=300, s-maxage=3600'

function getEdgeCache(): Cache | null {
  try {
    const g = globalThis as unknown as { caches?: { default?: Cache } }
    return g.caches?.default ?? null
  } catch {
    return null
  }
}

/** Same ECB reference feed used by Launchpad; market values remain USD internally. */
export async function GET() {
  const edgeCache = getEdgeCache()
  const cacheKey = edgeCache ? new Request(FX_EDGE_CACHE_KEY, { method: 'GET' }) : null
  if (edgeCache && cacheKey) {
    const hit = await edgeCache.match(cacheKey).catch(() => undefined)
    if (hit) return hit
  }

  try {
    const response = await fetch('https://api.frankfurter.dev/v1/latest?base=USD', {
      signal: AbortSignal.timeout(6000), cache: 'no-store',
    })
    const table = response.ok ? parseFxTable(await response.json()) : null
    if (table) {
      const res = Response.json(table, { headers: { 'Cache-Control': FX_CACHE_CONTROL } })
      if (edgeCache && cacheKey) {
        await edgeCache.put(cacheKey, res.clone()).catch(() => undefined)
      }
      return res
    }
  } catch { /* No conversion is safer than relabeling USD. */ }
  return Response.json({ error: 'Exchange rates unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
}
