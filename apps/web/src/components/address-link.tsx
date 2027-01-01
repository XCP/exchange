import Link from 'next/link'
import type { ReactNode } from 'react'
import { formatAddress } from '@/utils/format-address'

/** An address, leading to everything it has here. */
export function AddressLink({ address, className = 'underline-offset-4 hover:underline', children }: { address: string; className?: string; children?: ReactNode }) {
  return <Link href={`/portfolio/${address}`} prefetch={false} title={address} className={className}>{children ?? formatAddress(address)}</Link>
}
