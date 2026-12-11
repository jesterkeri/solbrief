import { useSyncExternalStore } from 'react'

// What happened to the most recent notification tap, shown on the Notification test screen so a
// failed deep link can be diagnosed from a screenshot (no device logs needed). Data keys and the
// eventId, never other values. Those come from push data, so setLastTap shows each one in quotes
// (JSON-escaped, control and direction characters replaced): push text then cannot pass itself off
// as part of the report, such as a line break plus "result: ...", or a key "b, c" that reads as two
// keys. Text outside quotes is always the app's own.
export type LastTap = {
  action: string
  at: string
  contentKeys: string[]
  eventId: string
  remoteKeys: string[]
  result: string
  source: string
}

// What the handler passes in: raw strings from the push, and eventId null when there was none.
export type TapReport = Omit<LastTap, 'eventId'> & { eventId: string | null }

let current: LastTap | null = null
const listeners = new Set<() => void>()

const MAX_KEYS_SHOWN = 20
const MAX_TEXT = 80
// C0 and C1 controls (line breaks included), line and paragraph separators, and bidi controls.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/g

function quote(text: string): string {
  const safe = text.replace(UNSAFE, '?')
  const shown = JSON.stringify(safe.slice(0, MAX_TEXT))
  return safe.length > MAX_TEXT ? `${shown}... (${safe.length} chars)` : shown
}

function quoteKeys(keys: string[]): string[] {
  const shown = keys.slice(0, MAX_KEYS_SHOWN).map(quote)
  return keys.length > MAX_KEYS_SHOWN ? [...shown, `(+${keys.length - MAX_KEYS_SHOWN} more)`] : shown
}

export function setLastTap(tap: TapReport) {
  current = {
    action: quote(tap.action),
    at: tap.at,
    contentKeys: quoteKeys(tap.contentKeys),
    eventId: tap.eventId === null ? 'none' : quote(tap.eventId),
    remoteKeys: quoteKeys(tap.remoteKeys),
    result: tap.result.replace(UNSAFE, '?'), // the app's own text, but may hold a router error message
    source: tap.source,
  }
  for (const l of listeners) l()
}

export function useLastTap(): LastTap | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}
