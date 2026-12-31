import { describe, expect, it } from 'vitest'
import { cleanText, MAX_MESSAGES, merge, pieces, readFrame, type ChatMessage } from '@/lib/chat/protocol'

const message = (over: Partial<ChatMessage> = {}): ChatMessage => ({ id: 'message-1', authorId: 'a'.repeat(64), handle: 'PepeABCD', text: 'gm', createdAt: 1_790_000_000_000, ...over })

describe('what the chat room sends', () => {
  it('reads history, a message and the count', () => {
    expect(readFrame(JSON.stringify({ type: 'history', messages: [message()], count: 2, holderOnly: false }))).toEqual({ type: 'history', messages: [message()], count: 2 })
    expect(readFrame(JSON.stringify({ type: 'message', message: message() }))).toEqual({ type: 'message', message: message(), count: undefined })
    expect(readFrame('{"type":"presence","count":3}')).toEqual({ type: 'presence', count: 3 })
  })

  it('drops what does not fit, keeping the rest', () => {
    const bad = [message({ text: 'x'.repeat(281) }), message({ text: '' }), message({ handle: '<b>' }), message({ authorId: 'me' }), message({ createdAt: NaN }), null, 4]
    expect(readFrame(JSON.stringify({ type: 'history', messages: [...bad, message()] }))).toMatchObject({ messages: [message()] })
    for (const raw of ['', 'nope', '[]', '{"type":"presence","count":-1}', '{"type":"message"}', '{"type":"settings"}', new ArrayBuffer(4)]) expect(readFrame(raw)).toBeNull()
  })

  it('shows each message once, oldest first, up to what the room keeps', () => {
    const b = message({ id: 'message-2', createdAt: message().createdAt + 1 })
    expect(merge([b, message(), b])).toEqual([message(), b])
    expect(merge(Array.from({ length: MAX_MESSAGES + 5 }, (_, i) => message({ id: `message-${i}`, createdAt: i + 1 })))).toHaveLength(MAX_MESSAGES)
  })
})

describe('what can be posted', () => {
  it('counts characters as people do and allows three lines', () => {
    expect(cleanText('  gm\r\nfrens ')).toBe('gm\nfrens')
    expect(cleanText('🐸'.repeat(280))).not.toBeNull()
    for (const text of ['', '   ', '🐸'.repeat(281), 'a\nb\nc\nd', 'a\u0000b']) expect(cleanText(text)).toBeNull()
  })

  it('links assets and nothing else', () => {
    expect(pieces('buy $PEPECASH, sell $XCP.')).toEqual([{ text: 'buy ' }, { text: '$PEPECASH', asset: 'PEPECASH' }, { text: ', sell ' }, { text: '$XCP', asset: 'XCP' }, { text: '.' }])
    for (const text of ['$100', '$pepe', 'US$PEPECASH', '$AAAAA', '$ABC', 'https://x.example']) expect(pieces(text)).toEqual([{ text }])
  })
})
