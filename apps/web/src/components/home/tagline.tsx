'use client'

import { useSyncExternalStore } from 'react'

const LINES = [
  "The Yahoo Finance of Counterparty's protocol.",
  'The Bloomberg Terminal of cartoon frogs.',
  'Bloomberg Terminal, minus the $30,000 a year.',
  'The Nasdaq of Rare Pepes.',
  'Wall Street for people who own a JPEG of soup.',
  'Serious charts for unserious assets.',
  'Institutional-grade frog trading.',
  "Price discovery for things that shouldn't have prices.",
  'Fundamentals not included.',
  'Trading JPEGs since before it was embarrassing.',
  'No counterparty risk. Just Counterparty.',
  'Settles in about ten minutes. Established 2014.',
  'Your order is in the mempool. So are your feelings.',
  'Like Ordinals and Runes but made in 2014.',
  // The post-quantum argument of December 2026. Retire these once nobody remembers it.
  '10 trillion years to crack a key. Ten minutes to buy a frog.',
  'Waystone or Hashstone, the frogs keep trading.',
  'We dropped the tripwire too.',
  'Not post-quantum. Barely post-2014.',
]

/** Long enough to read one, look away, and come back to another. */
const HOLD_MS = 8000

let deck: string[] = []
let current: string | null = null

/** The next line off a shuffled deck, so every line comes up before any repeats. */
function deal(): string {
  if (deck.length === 0) {
    deck = [...LINES]
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[deck[i], deck[j]] = [deck[j], deck[i]]
    }
    // A fresh deck must not open on the line still showing.
    if (deck.at(-1) === current) deck.reverse()
  }
  return deck.pop()!
}

function subscribe(changed: () => void) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {}
  const timer = setInterval(() => {
    current = deal()
    changed()
  }, HOLD_MS)
  return () => clearInterval(timer)
}

const now = () => (current ??= deal())
/** The server can't know which line a browser will draw, so it leaves the space empty. */
const onServer = () => null

/** One of several descriptions of the place, none of them entirely serious. */
export function Tagline() {
  const line = useSyncExternalStore(subscribe, now, onServer)
  return (
    // Room for two lines on a phone and one elsewhere, so a longer joke moves nothing.
    <p className="mt-6 min-h-14 text-pretty text-lg text-zinc-400 sm:min-h-7">
      {line && <span key={line} className="block transition-opacity duration-700 starting:opacity-0 motion-reduce:transition-none">{line}</span>}
    </p>
  )
}
