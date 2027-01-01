'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { isAddress, readAddress } from '@/lib/address'

/** Opens any address's portfolio. Pasting one is enough. */
export function FindAddress() {
  const router = useRouter()
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  const open = (typed: string) => {
    const address = readAddress(typed)
    if (!isAddress(address)) return setWrong(address !== '')
    setText('')
    router.push(`/portfolio/${address}`)
  }
  return (
    <form className="w-full sm:w-80" onSubmit={(e) => { e.preventDefault(); open(text) }}>
      <div className={`flex h-12 items-center gap-3 rounded-full bg-zinc-900 pl-4 pr-1.5 ring-inset focus-within:ring-1 ${wrong ? 'ring-1 ring-amber-400/70' : 'ring-zinc-600'}`}>
        <input
          value={text} spellCheck={false} autoComplete="off" autoCapitalize="off" placeholder="Any address" aria-label="Look up an address" aria-invalid={wrong}
          onChange={(e) => { setText(e.target.value); setWrong(false) }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text')
            if (!isAddress(readAddress(pasted))) return
            e.preventDefault()
            open(pasted)
          }}
          className="min-w-0 flex-1 bg-transparent text-zinc-100 outline-none placeholder:text-zinc-500"
        />
        {text && <button type="submit" className="h-9 rounded-full bg-zinc-800 px-4 font-medium text-zinc-100 transition-colors hover:bg-zinc-700">Open</button>}
      </div>
      {wrong && <p role="alert" className="mt-1.5 pl-4 text-sm text-amber-300">Not a Bitcoin address</p>}
    </form>
  )
}
