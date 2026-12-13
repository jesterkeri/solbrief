import { useSyncExternalStore } from 'react'

import type { ActionSeen } from '@/features/brief/push/notification-event-id'

// What happened to the most recent notification tap, shown on the Notification test screen so a
// failed deep link can be diagnosed from a screenshot (no device logs needed). Data keys and the
// eventId, never other values. Those come from push data, so setLastTap shows each one in quotes
// (JSON-escaped, every character outside printable ASCII escaped): push text then cannot pass itself off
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

// What the handler passes in: raw strings from the push. eventId is null when there was none, and
// eventIdInvalid is true when one was there but unusable (wrong type, empty, or copies disagree).
// action and the key lists are null when the response could not be read (shown as unknown, unquoted).
export type TapReport = Omit<LastTap, 'action' | 'contentKeys' | 'eventId' | 'remoteKeys'> & {
  action: ActionSeen | string | null // a plain string is a received action
  contentKeys: string[] | null
  remoteKeys: string[] | null
  eventId: string | null
  eventIdInvalid?: boolean
  eventIdUnknown?: boolean // the response could not be read, so whether it had one is unknown
}

let current: LastTap | null = null
const listeners = new Set<() => void>()

const MAX_KEYS_SHOWN = 20
const MAX_TEXT = 80
// Only printable ASCII is shown as itself. Anything else (line breaks, invisible, direction or
// look-alike characters) could make push text read as something it is not, so it is shown as a
// visible escape. An allowlist, because a list of bad characters is never complete.
const NOT_PRINTABLE_ASCII = /[^\x20-\x7e]/g
const escape = (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`

function quote(text: string): string {
  const shown = JSON.stringify(text.slice(0, MAX_TEXT)).replace(NOT_PRINTABLE_ASCII, escape)
  return text.length > MAX_TEXT ? `${shown}... (${text.length} chars)` : shown
}

function quoteKeys(keys: string[]): string[] {
  const shown = keys.slice(0, MAX_KEYS_SHOWN).map(quote)
  return keys.length > MAX_KEYS_SHOWN ? [...shown, `(+${keys.length - MAX_KEYS_SHOWN} more)`] : shown
}

// Only a received string is quoted; the other cases are the app's own words.
function showAction(action: ActionSeen | string | null): string {
  if (action === null) {
    return 'unknown'
  }
  if (typeof action === 'string') {
    return quote(action)
  }
  if ('value' in action) {
    return quote(action.value)
  }
  return 'missing' in action ? 'none given' : `malformed (${action.malformedType}, not text)`
}

// The report without its time and result, formatted (quoted and shortened), so its size is bounded
// whatever the push held. The handler keeps one per tap that could not open, for Try again.
export type TapShown = Omit<LastTap, 'at' | 'result'>

export function setLastTap(tap: TapReport) {
  setShownTap(showTap(tap), tap.at, tap.result)
}

export function setShownTap(shown: TapShown, at: string, result: string) {
  current = {
    ...shown,
    at,
    result: result.replace(NOT_PRINTABLE_ASCII, '?'), // the app's own text, but may hold a router error message
  }
  for (const l of listeners) l()
}

export function showTap(tap: Omit<TapReport, 'at' | 'result'>): TapShown {
  return {
    action: showAction(tap.action),
    contentKeys: tap.contentKeys === null ? ['unknown'] : quoteKeys(tap.contentKeys),
    eventId: tap.eventIdUnknown
      ? 'unknown (response unreadable)'
      : tap.eventIdInvalid
        ? 'invalid (wrong type, empty, or copies disagree)'
        : tap.eventId === null
          ? 'none'
          : quote(tap.eventId),
    remoteKeys: tap.remoteKeys === null ? ['unknown'] : quoteKeys(tap.remoteKeys),
    source: tap.source,
  }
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
