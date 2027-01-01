/**
 * What the chat room sends and takes. The room is xcp.fun's, shared with this
 * site, so these are its limits and its frame shapes. Anything that does not fit
 * them is dropped rather than shown.
 */
export const MAX_LENGTH = 280
export const MAX_LINES = 3
export const MAX_MESSAGES = 200
export const COOLDOWN_SECONDS = 3

export interface ChatMessage {
  id: string
  /** Who wrote it. The same wallet always has the same one; the name is only how it reads. */
  authorId: string
  handle: string
  text: string
  createdAt: number
}

export type ChatFrame =
  | { type: 'history'; messages: ChatMessage[]; count?: number }
  | { type: 'message'; message: ChatMessage; count?: number }
  | { type: 'presence'; count: number }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const lines = (v: string) => v.replace(/\r\n?|\u0085|\u2028|\u2029/g, '\n')

/** What would be posted, or null when the room would refuse it. */
export function cleanText(value: string): string | null {
  const text = lines(value).trim()
  if (/[\p{Cc}\p{Cs}]/u.test(text.replace(/[\n\t]/g, ''))) return null
  return text && [...text].length <= MAX_LENGTH && text.split('\n').length <= MAX_LINES ? text : null
}

export function readMessage(v: unknown): ChatMessage | null {
  if (!isRecord(v)) return null
  const { id, authorId, handle, text, createdAt } = v
  if (typeof id !== 'string' || !/^[\w-]{8,80}$/.test(id)) return null
  if (typeof authorId !== 'string' || !/^[a-f0-9]{64}$/.test(authorId)) return null
  if (typeof handle !== 'string' || !/^[A-Za-z][\w-]{2,47}$/.test(handle)) return null
  if (typeof text !== 'string' || cleanText(text) !== text) return null
  if (typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt) || createdAt <= 0) return null
  return { id, authorId, handle, text, createdAt }
}

export function readFrame(raw: unknown): ChatFrame | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGES * 2_000) return null
  let v: unknown
  try { v = JSON.parse(raw) } catch { return null }
  if (!isRecord(v)) return null
  const count = typeof v.count === 'number' && Number.isSafeInteger(v.count) && v.count >= 0 ? v.count : undefined
  if (v.type === 'presence') return count === undefined ? null : { type: 'presence', count }
  if (v.type === 'message') {
    const message = readMessage(v.message)
    return message && { type: 'message', message, count }
  }
  if (v.type === 'history' && Array.isArray(v.messages)) {
    return { type: 'history', messages: v.messages.slice(-MAX_MESSAGES).map(readMessage).filter((m) => m !== null), count }
  }
  return null
}

/** Oldest first, each once, and no more than the room itself keeps. */
export function merge(messages: ChatMessage[]): ChatMessage[] {
  return [...new Map(messages.map((m) => [m.id, m])).values()]
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    .slice(-MAX_MESSAGES)
}

/** Text split at the assets it names, as in $PEPECASH, which are worth a link. */
export function pieces(text: string): { text: string; asset?: string }[] {
  const out: { text: string; asset?: string }[] = []
  let at = 0
  for (const m of text.matchAll(/(?<![\w$])\$(XCP|BTC|[B-Z][A-Z]{3,11})(?!\w|\.\w)/g)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) })
    out.push({ text: m[0], asset: m[1] })
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}
