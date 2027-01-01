import { dexUrl } from '@/lib/api/client'
import { useDexSWR } from '@/lib/api/use-dex-swr'
import type { ActivityDay } from '@/lib/activity'

const NONE: ActivityDay[] = []

/** Every day something happened to an asset. */
export function useAssetActivity(asset: string | null | undefined) {
  const { data, isLoading } = useDexSWR<{ activity: ActivityDay[] }>(asset ? dexUrl(`/asset/${encodeURIComponent(asset)}/activity`) : null, { revalidateOnFocus: false })
  return { days: data?.activity ?? NONE, isLoading }
}
