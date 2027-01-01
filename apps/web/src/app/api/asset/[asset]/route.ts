import { assetInfoUrl, holdersUrl } from '@/lib/api/counterparty'
import { discard } from '@/lib/net'

/** An asset name, or a parent's name and a subasset's. */
const NAME = /^[A-Za-z0-9]{1,21}(\.[^/?#]{1,249})?$/

/**
 * An asset's own record, or who holds the most of it, for a browser the node
 * has turned away. The same for every visitor, so one answer serves them all.
 */
export async function GET(request: Request, { params }: { params: Promise<{ asset: string }> }) {
  const asset = decodeURIComponent((await params).asset)
  const part = new URL(request.url).searchParams.get('part')
  if (!NAME.test(asset) || (part !== 'info' && part !== 'holders')) return Response.json({ error: 'Not found' }, { status: 404 })
  let upstream: Response
  try {
    upstream = await fetch(part === 'info' ? assetInfoUrl(asset) : holdersUrl(asset), { signal: AbortSignal.timeout(8_000) })
  } catch {
    return Response.json({ error: 'Counterparty unreachable' }, { status: 502, headers: { 'cache-control': 'no-store' } })
  }
  if (!upstream.ok) {
    await discard(upstream)
    return Response.json({ error: 'Not available' }, { status: upstream.status, headers: { 'cache-control': 'no-store' } })
  }
  // Untouched, because quantities can be too large for JSON numbers to survive a rewrite.
  return new Response(upstream.body, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=60, s-maxage=300' } })
}
