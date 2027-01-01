'use client'

import Link from 'next/link'
import { RiTerminalBoxLine } from 'react-icons/ri'
import { TopNav } from '@/components/top-nav'
import { SearchPalette } from '@/components/search-palette'
import { WalletButton } from '@/components/wallet-button'

/** Where you are, where you can go, find something, connect. Prices and fees live in the bar along the bottom. */
export function TopBar() {
  return (
    <header className="sticky top-0 z-50 bg-zinc-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[90rem] flex-wrap items-center gap-x-8 px-4 py-2.5 sm:px-6 md:flex-nowrap">
        <Link href="/" className="flex h-11 items-center gap-2 text-[17px] font-semibold tracking-tight text-zinc-50">
          <RiTerminalBoxLine aria-hidden className="text-[22px] text-green-500" />
          XCP DEX
        </Link>
        <div className="order-last -mx-2 w-[calc(100%+1rem)] overflow-x-auto px-2 md:order-none md:w-auto">
          <TopNav />
        </div>
        <div className="ml-auto flex min-w-0 items-center justify-end gap-3 md:flex-1">
          <SearchPalette />
          <WalletButton />
        </div>
      </div>
    </header>
  )
}
