'use client'

import { SWRConfig } from 'swr'
import { assetInfoUrl, holdersUrl } from '@/lib/api/counterparty'
import { parseJsonLossless } from '@/lib/api/lossless-json'

/** Puts what the server already looked up where the page's own requests will look for it, so it is there from the first paint. */
export function AssetFacts({ asset, info, holders, children }: { asset: string; info: string | null; holders: string | null; children: React.ReactNode }) {
  const fallback = {
    ...(info ? { [assetInfoUrl(asset)]: parseJsonLossless(info) } : {}),
    ...(holders ? { [holdersUrl(asset)]: parseJsonLossless(holders) } : {}),
  }
  return <SWRConfig value={{ fallback }}>{children}</SWRConfig>
}
