'use client'

import { useState } from 'react'
import Image from 'next/image'
import { AssetArt } from '@/components/home/live-table'
import { XCP_IMG_BASE } from '@/utils/constants'

/** The card itself, at a size that can be made out; the plain icon for assets with no picture. */
export function CardArt({ asset, label, className = 'h-28 w-20' }: { asset: string; label: string; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (broken || asset === 'XCP' || asset === 'BTC') return <AssetArt asset={asset} className="size-16 rounded-2xl" size={64} />
  return <span className={`relative block ${className}`}><Image src={`${XCP_IMG_BASE}/card/${encodeURIComponent(asset)}`} alt={label} fill unoptimized sizes="112px" onError={() => setBroken(true)} className="object-contain object-top" /></span>
}
