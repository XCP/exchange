import type { MetadataRoute } from 'next'
import { fetchCollections } from '@/lib/api/server'

export const revalidate = 86_400
const SITE = 'https://xcpdex.com'

/** The pages there is one of. Assets number in the hundreds of thousands and are found through the lists. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const collections = (await fetchCollections()) ?? []
  return [
    '', '/XCP', '/PEPECASH', '/explore/orders', '/explore/dispensers', '/explore/pools', '/stats', '/price', '/price/XCP', '/price/BTC', '/methodology',
    ...['orders', 'dispensers'].flatMap((list) => collections.map((c) => `/explore/${list}/${c.slug}`)),
  ].map((path) => ({ url: `${SITE}${path}` }))
}
