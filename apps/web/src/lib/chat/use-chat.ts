'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import useSWR from 'swr'
import { signIn, type ConnectionProof } from '@xcp/wallet-sdk'
import { cleanText, COOLDOWN_SECONDS, merge, readFrame, readMessage, type ChatMessage } from '@/lib/chat/protocol'
import { useWallet } from '@/lib/wallet/wallet-context'

const WS_URL = process.env.NEXT_PUBLIC_CHAT_WS_URL ?? 'wss://api.xcp.fun/ws/chat'
const POST_URL = process.env.NEXT_PUBLIC_CHAT_POST_URL ?? 'https://xcp.fun/api/chat/remote'
const PREVIEW_URL = process.env.NEXT_PUBLIC_CHAT_PREVIEW_URL ?? 'https://api.xcp.fun/v2/chat/preview'
const MAX_WAIT_MS = 30_000

/** The room, for as long as `open`. A closed panel holds no connection. */
export function useRoom(open: boolean) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [count, setCount] = useState<number | null>(null)
  const [live, setLive] = useState(false)
  const add = useCallback((m: ChatMessage) => setMessages((now) => merge([...now, m])), [])

  useEffect(() => {
    if (!open) return
    let stopped = false
    let socket: WebSocket | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let tries = 0
    const connect = () => {
      const ws = new WebSocket(WS_URL)
      socket = ws
      ws.onmessage = (e) => {
        const frame = stopped ? null : readFrame(e.data)
        if (!frame) return
        if (frame.count !== undefined) setCount(frame.count)
        // What the room sends on joining is the whole of it, so anything since removed goes too.
        if (frame.type === 'history') { tries = 0; setLive(true); setMessages(merge(frame.messages)) }
        if (frame.type === 'message') add(frame.message)
      }
      ws.onclose = () => {
        if (stopped) return
        setLive(false)
        setCount(null)
        timer = setTimeout(connect, Math.min(MAX_WAIT_MS, 1_000 * 2 ** tries++) * (0.75 + Math.random() / 4))
      }
      ws.onerror = () => ws.close()
    }
    connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      socket?.close()
      setLive(false)
      setCount(null)
    }
  }, [open, add])

  return { messages, count, live, add }
}

const store = {
  read: (key: string) => { try { return localStorage.getItem(key) } catch { return null } },
  write: (key: string, value: string | null) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* Kept for this visit only. */ } },
}

const SEEN = 'xcpdex:chat-seen:v1'
const RECENT_MS = 24 * 60 * 60 * 1000

/** Whether something was said since the panel was last open. One small cached read, not a connection. */
export function useUnread(open: boolean, latest: number) {
  const [seen, setSeen] = useState<number | null>(null)
  const { data } = useSWR<{ at: number; when: number }>(open ? null : PREVIEW_URL, async (url: string) => {
    const body = await fetch(url).then((r) => r.json()) as { result?: { messages?: unknown[] } }
    const at = Math.max(0, ...(body.result?.messages ?? []).map((m) => readMessage(m)?.createdAt ?? 0))
    return { at, when: Date.now() }
  }, { refreshInterval: 300_000, revalidateOnFocus: false, shouldRetryOnError: false })
  useEffect(() => {
    if (!open || !latest) return
    store.write(SEEN, String(latest))
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirrors what was just stored
    setSeen(latest)
  }, [open, latest])
  if (open || !data) return false
  // Someone who has never opened it is shown a dot only while the room is busy.
  return data.at > (seen ?? Number(store.read(SEEN) ?? 0)) && data.when - data.at < RECENT_MS
}

const TOKEN = 'xcpdex:chat:v1'
interface Pass { address: string; token: string; authorId: string; handle: string }

function readPass(address: string | null): Pass | null {
  try {
    const p = JSON.parse(store.read(TOKEN) ?? 'null') as Pass | null
    return p && address && p.address === address && typeof p.token === 'string' ? p : null
  } catch { return null }
}

const WHY: Record<string, string> = {
  banned: 'You are banned from chat',
  muted: 'You can’t post right now',
  disabled: 'Chat is off right now',
  insufficient_xcp: 'You need 1 XCP to post',
  duplicate_message: 'Already said that',
  invalid_message: 'Too long',
}

async function ask(body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const r = await fetch(POST_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }
}

/** Posting: proving the wallet once a week, then sending. */
export function usePost(open: boolean, add: (m: ChatMessage) => void) {
  const wallet = useWallet()
  const address = wallet.status === 'connected' ? wallet.address : null
  const [pass, setPass] = useState<Pass | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Seconds until the room will take another. */
  const [wait, setWait] = useState(0)
  /** Kept while a send is unanswered, so trying again can never post it twice. */
  const pending = useRef<{ text: string; address: string; id: string } | null>(null)
  const tried = useRef<string | null>(null)
  const mine = pass?.address === address ? pass : null

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const trade = useCallback(async (proof: ConnectionProof) => {
    const { ok, data } = await ask({ proof })
    if (!ok || data.address !== proof.address || typeof data.token !== 'string') return false
    const next = { address: proof.address, token: data.token, authorId: String(data.authorId), handle: String(data.handle) }
    store.write(TOKEN, JSON.stringify(next))
    setPass(next)
    return true
  }, [])

  // Connecting already had the wallet sign who it is. While that is fresh it does for chat too, with nothing more to approve.
  const { connectionProof, proofStatus } = wallet
  useEffect(() => {
    if (!open || !address) return
    const kept = readPass(address)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from storage, which is not there on the server
    if (kept) return setPass(kept)
    if (proofStatus !== 'verified' || !connectionProof || connectionProof.address !== address || tried.current === connectionProof.message) return
    tried.current = connectionProof.message
    trade(connectionProof).catch(() => {})
  }, [open, address, connectionProof, proofStatus, trade])

  const start = async () => {
    setBusy(true); setError(null)
    try {
      if (!await trade(await signIn(wallet.session, window.location.origin))) setError('Couldn’t sign in')
    } catch (e) {
      // Closing the wallet's window is an answer, not a fault.
      if ((e as { code?: unknown })?.code !== 'user_rejected') setError('Couldn’t sign in')
    } finally { setBusy(false) }
  }

  /** True once it is posted. */
  const send = async (draft: string): Promise<boolean> => {
    const text = cleanText(draft)
    if (!mine || !text || busy || wait > 0) return false
    if (pending.current?.text !== text || pending.current.address !== mine.address) pending.current = { text, address: mine.address, id: crypto.randomUUID() }
    setBusy(true); setError(null)
    try {
      const { status, data } = await ask({ token: mine.token, address: mine.address, text, requestId: pending.current.id })
      const message = data.ok === true ? readMessage(data.message) : null
      if (message) {
        pending.current = null
        add(message)
        setWait(COOLDOWN_SECONDS)
        return true
      }
      if (status === 401 || status === 409) { store.write(TOKEN, null); setPass(null); return false }
      if (typeof data.retryAfter === 'number') setWait(Math.min(3_600, Math.max(1, Math.ceil(data.retryAfter))))
      setError(data.error === 'rate_limited' ? null : WHY[String(data.error)] ?? 'Couldn’t send')
    } catch {
      setError('Couldn’t send')
    } finally { setBusy(false) }
    return false
  }

  return { address, me: mine, busy, error, wait, start, send }
}

const MUTED = 'xcpdex:chat-muted:v1'
const listeners = new Set<() => void>()
let cache: { raw: string | null; list: string[] } = { raw: null, list: [] }
const NONE: string[] = []
function readMuted(): string[] {
  const raw = store.read(MUTED)
  if (raw !== cache.raw) {
    let list: unknown = []
    try { list = JSON.parse(raw ?? '[]') } catch { /* Unreadable is the same as empty. */ }
    cache = { raw, list: Array.isArray(list) ? list.filter((a): a is string => typeof a === 'string') : [] }
  }
  return cache.list
}
function setMuted(list: string[]) {
  store.write(MUTED, JSON.stringify(list.slice(-100)))
  listeners.forEach((l) => l())
}

/** People this browser would rather not hear from. Nobody else is told. */
export function useMuted() {
  const muted = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, readMuted, () => NONE)
  return { muted, mute: (id: string) => setMuted([...readMuted().filter((a) => a !== id), id]), clear: () => setMuted([]) }
}
