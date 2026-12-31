'use client'

import { BlockClock, MempoolStream } from '@/components/home/live-table'

/** What Counterparty has seen but Bitcoin has not yet confirmed, and what it confirmed last. */
export default function MempoolPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-12 sm:px-6">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-zinc-50">Mempool</h1>
        <BlockClock />
      </div>
      <p className="mb-6 mt-3 text-zinc-400">Orders, dispensers and dispenses that are broadcast, but not in a block yet. Anything pending can still be replaced or dropped.</p>
      <MempoolStream limit={40} />
    </main>
  )
}
