'use client'

import { trackOnce } from '@/lib/analytics'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { age } from '@/lib/age'
import { cleanText, MAX_LENGTH, pieces, type ChatMessage } from '@/lib/chat/protocol'
import { useMuted, usePost, useRoom, useUnread } from '@/lib/chat/use-chat'
import { useNow } from '@/lib/hooks/useNow'
import { useConnectFlow } from '@/lib/wallet/useConnectFlow'

/** The button in the bottom bar and the room it opens, which stays open from page to page. */
export function Trollbox() {
  const [open, setOpen] = useState(false)
  /** Kept here so closing the panel does not lose a half-written message. */
  const [draft, setDraft] = useState('')
  const room = useRoom(open)
  const unread = useUnread(open, room.messages.at(-1)?.createdAt ?? 0)
  const button = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); button.current?.focus() }
  return (
    <>
      <button ref={button} type="button" aria-expanded={open} aria-label="Trollbox" onClick={() => { if (!open) trackOnce('chat opened'); setOpen(!open) }} className={`flex h-full items-center gap-1.5 font-medium transition-colors hover:text-zinc-100 ${open ? 'text-zinc-100' : ''}`}>
        <span className="relative">
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M2 3.5h12v8H7.5L4.5 14v-2.5H2z" /></svg>
          {unread && <span className="absolute -right-1 -top-1 size-2 rounded-full bg-green-500"><span className="sr-only">New messages</span></span>}
        </span>
        <span className="max-sm:hidden">Trollbox</span>
      </button>
      {open && <Panel room={room} draft={draft} setDraft={setDraft} onClose={close} />}
    </>
  )
}

function Panel({ room, draft, setDraft, onClose }: { room: ReturnType<typeof useRoom>; draft: string; setDraft: React.Dispatch<React.SetStateAction<string>>; onClose: () => void }) {
  const { messages, count, live, add } = room
  const post = usePost(true, add)
  const { muted, mute, clear } = useMuted()
  const field = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLOListElement>(null)
  /** Follows the newest message unless someone has scrolled back to read. */
  const atEnd = useRef(true)
  const shown = messages.filter((m) => !muted.includes(m.authorId))

  useLayoutEffect(() => {
    if (atEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [shown.length, live])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const mention = (handle: string) => {
    setDraft((d) => `${d}${d && !/\s$/.test(d) ? ' ' : ''}@${handle} `)
    field.current?.focus()
  }

  return (
    <section role="dialog" aria-label="Trollbox" className="fixed inset-x-2 bottom-12 z-40 flex h-[min(34rem,calc(100dvh-8rem))] flex-col whitespace-normal rounded-3xl bg-zinc-900 text-zinc-300 shadow-2xl shadow-black/70 ring-1 ring-zinc-800 sm:left-auto sm:right-6 sm:w-96">
      <header className="flex h-14 shrink-0 items-center gap-2 pl-5 pr-2">
        <h2 className="text-lg font-semibold tracking-[-0.01em] text-zinc-50">Trollbox</h2>
        <span role="status" className="text-sm text-zinc-400">{live ? count !== null && <>{count} here</> : 'Connecting…'}</span>
        <button type="button" aria-label="Close" onClick={onClose} className="ml-auto flex size-10 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-50">
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M3 3l10 10M13 3L3 13" /></svg>
        </button>
      </header>
      <ol ref={list} role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => { const n = e.currentTarget; atEnd.current = n.scrollHeight - n.scrollTop - n.clientHeight < 48 }} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-2 focus-visible:outline-none">
        {live && shown.length === 0 && <li className="pt-20 text-center text-zinc-500">Nobody has said anything yet</li>}
        {shown.map((m) => <Line key={m.id} message={m} mine={m.authorId === post.me?.authorId} me={post.me?.handle} onName={() => mention(m.handle)} onMute={() => mute(m.authorId)} />)}
      </ol>
      {muted.length > 0 && <button type="button" onClick={clear} className="shrink-0 px-5 py-1 text-left text-sm text-zinc-400 hover:text-zinc-100">Unmute all ({muted.length})</button>}
      <Composer post={post} draft={draft} setDraft={setDraft} field={field} />
    </section>
  )
}

function Line({ message: m, mine, me, onName, onMute }: { message: ChatMessage; mine: boolean; me?: string; onName: () => void; onMute: () => void }) {
  const now = useNow()
  const called = !mine && me != null && new RegExp(`@${me}(?![\\w-])`, 'i').test(m.text)
  return (
    <li className={`group overflow-clip [overflow-wrap:anywhere] ${called ? '-mx-2 rounded-xl bg-amber-400/10 px-2 py-1' : ''}`}>
      <div className="flex items-baseline gap-2">
        <button type="button" onClick={onName} aria-label={`Mention ${m.handle}`} className={`font-semibold hover:underline ${mine ? 'text-green-400' : 'text-zinc-50'}`}>{m.handle}</button>
        <time dateTime={new Date(m.createdAt).toISOString()} className="text-xs text-zinc-500">{age(m.createdAt / 1000, now)}</time>
        {!mine && <button type="button" onClick={onMute} aria-label={`Mute ${m.handle}`} className="ml-auto text-xs text-zinc-400 hover:text-zinc-100 focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">Mute</button>}
      </div>
      <p className="whitespace-pre-wrap text-[15px] leading-snug">
        {pieces(m.text).map((p, i) => p.asset
          ? <Link key={i} prefetch={false} href={p.asset === 'BTC' ? '/price/BTC' : `/${p.asset}`} className="font-medium text-zinc-50 underline decoration-zinc-600 underline-offset-2 hover:decoration-zinc-300">{p.text}</Link>
          : p.text)}
      </p>
    </li>
  )
}

const WIDE = 'flex h-12 w-full items-center justify-center rounded-full bg-zinc-100 font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-50'

/** One step at a time: a wallet, then who it is, then what they have to say. */
function Composer({ post, draft, setDraft, field }: { post: ReturnType<typeof usePost>; draft: string; setDraft: (v: string) => void; field: React.RefObject<HTMLTextAreaElement | null> }) {
  const connect = useConnectFlow()
  const { wait } = post
  const length = [...draft.trim()].length
  const ok = cleanText(draft) !== null
  const submit = async () => {
    if (await post.send(draft)) setDraft('')
  }
  const said = post.error ?? connect.connectError ?? (draft.trim() && !ok ? length > MAX_LENGTH ? `${length} / ${MAX_LENGTH}` : '3 lines at most' : null)
  return (
    <div className="shrink-0 p-3">
      {said && <p role="alert" className="px-2 pb-2 text-sm text-amber-300">{said}</p>}
      {!post.address ? <button type="button" onClick={connect.start} disabled={connect.connecting} className={WIDE}>{connect.connecting ? 'Connecting…' : 'Connect to chat'}</button>
        : !post.me ? <button type="button" onClick={post.start} disabled={post.busy} className={WIDE}>{post.busy ? 'Signing in…' : 'Sign in to chat'}</button>
          : (
            <form onSubmit={(e) => { e.preventDefault(); void submit() }} className="flex items-end gap-2 rounded-3xl bg-zinc-800 p-1.5 pl-4">
              <textarea
                ref={field} autoFocus rows={1} value={draft} aria-label="Message" placeholder={`Chat as ${post.me.handle}`}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit() } }}
                className="field-sizing-content max-h-24 min-w-0 flex-1 resize-none bg-transparent py-2 text-base text-zinc-100 outline-none placeholder:text-zinc-500"
              />
              <button type="submit" disabled={!ok || post.busy || wait > 0} className="h-10 shrink-0 rounded-full bg-zinc-100 px-4 text-[15px] font-semibold tabular-nums text-zinc-950 transition-colors hover:bg-white disabled:opacity-40">{wait > 0 ? `${wait}s` : 'Send'}</button>
            </form>
          )}
      {connect.walletModal}
    </div>
  )
}
