import { useSyncExternalStore } from 'react'

// What happened to the most recent notification tap, shown on the Notification test screen so a
// failed deep link can be diagnosed from a screenshot (no device logs needed). Data keys and the
// eventId, never other values. They come from push data, so setLastTap cleans them before they are
// shown: a line break or a direction control inside one could otherwise fake a line of the report.
export type LastTap = {
  action: string
  at: string
  contentKeys: string[]
  eventId: string
  remoteKeys: string[]
  result: string
  source: string
}

let current: LastTap | null = null
const listeners = new Set<() => void>()

const MAX_KEYS_SHOWN = 20
const MAX_TEXT = 80
// C0 and C1 controls (line breaks included), line and paragraph separators, and bidi controls.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/g

function clean(text: string): string {
  const safe = text.replace(UNSAFE, '?')
  return safe.length > MAX_TEXT ? `${safe.slice(0, MAX_TEXT)}... (${safe.length} chars)` : safe
}

function cleanKeys(keys: string[]): string[] {
  const shown = keys.slice(0, MAX_KEYS_SHOWN).map(clean)
  return keys.length > MAX_KEYS_SHOWN ? [...shown, `(+${keys.length - MAX_KEYS_SHOWN} more)`] : shown
}

export function setLastTap(tap: LastTap) {
  current = {
    action: clean(tap.action),
    at: tap.at,
    contentKeys: cleanKeys(tap.contentKeys),
    eventId: clean(tap.eventId),
    remoteKeys: cleanKeys(tap.remoteKeys),
    result: clean(tap.result),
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
