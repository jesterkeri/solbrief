// Where a tapped notification's eventId can live. expo-notifications puts the push's `data` in
// content.data; when Android itself displayed the notification, the Firebase message may carry it
// only in trigger.remoteMessage.data (string values; Expo's own payload sits in a JSON string `body`).
type Tapped = {
  actionIdentifier?: string
  notification?: {
    request?: {
      content?: { data?: unknown }
      identifier?: string
      trigger?: unknown
    }
  }
}

export type EventIdSource = 'content.data' | 'remoteMessage.data' | 'remoteMessage.data.body' | 'none'

// A place has the field when the key is there with any value except undefined (a JSON push cannot
// carry undefined, so it means the key is missing). Only a non-empty string there is a value: null, a
// number, an empty string or any other type makes the field invalid. The first place that has it
// decides the source. The field is valid only if every place that has it holds the same non-empty
// string; data that disagrees between places is invalid too (Expo copies one data object into each
// place, so a real push always agrees).
export type FieldState = 'absent' | 'valid' | 'invalid'
export type Field = { source: EventIdSource; state: FieldState; value: string | undefined }
type Found = { has: false } | { has: true; value: string | undefined }

function pick(obj: unknown, field: string, nullIsAbsent = false): Found {
  const v = obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[field] : undefined
  if (v === undefined || (nullIsAbsent && v === null)) {
    return { has: false }
  }
  return { has: true, value: typeof v === 'string' && v !== '' ? v : undefined }
}

function parseBody(body: unknown): unknown {
  if (typeof body !== 'string') {
    return undefined
  }
  try {
    return JSON.parse(body)
  } catch {
    return undefined // not JSON: nothing here
  }
}

// `legacy`: read as builds up to 196ccf0 did, where a null field counted as absent (used only to find the
// key such a build saved, adversary r49c).
export function fieldFromResponse(response: Tapped | null | undefined, field: string, legacy = false): Field {
  const request = response?.notification?.request
  const remote = (request?.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | undefined)?.remoteMessage
  const places: [Exclude<EventIdSource, 'none'>, Found][] = [
    ['content.data', pick(request?.content?.data, field, legacy)],
    ['remoteMessage.data', pick(remote?.data, field, legacy)],
    ['remoteMessage.data.body', pick(parseBody(remote?.data?.body), field, legacy)],
  ]
  const present = places.filter(
    (p): p is [Exclude<EventIdSource, 'none'>, { has: true; value: string | undefined }] => p[1].has,
  )
  if (present.length === 0) {
    return { source: 'none', state: 'absent', value: undefined }
  }
  const [source, first] = present[0]
  const agree = present.every(([, found]) => found.value !== undefined && found.value === first.value)
  return agree ? { source, state: 'valid', value: first.value } : { source, state: 'invalid', value: undefined }
}

// Each place that can hold push data must be absent (undefined or null) or the right container: an
// object for content.data and remoteMessage.data, a JSON object in a string for the body. Anything
// else is a malformed response, even if another place holds a valid field. Real Expo responses meet
// this: expo-notifications parses content.data from JSON (leaving it unset if that fails) and reads
// remoteMessage.data.body itself as a JSON object (NotificationData.kt).
// Reads the fields the app uses from the response once each, into plain data, so validation, routing
// and the diagnostic all see one observation: a getter cannot answer differently on a second read
// (Codex day1 r6). Each field is read with a normal property get, so a getter, hidden or not, still runs
// and a throwing one makes the response unreadable. Reads are remembered per object and key, so an
// object reached by two paths (one data object as both content.data and remoteMessage.data) is still
// read once (Codex day1 r7 F1). Of a data object only eventId and pushId (and, in remoteMessage.data, body)
// are read; its other keys
// are kept by name only, for the diagnostic, with their values never read (r7 F2). Everything else on
// the response, such as expo-notifications' own deprecated `dataString` getter, is never read.
const NOT_AN_OBJECT = '[not an object]'
// `seen` receives the request identifier and notification date as soon as they are read, so a response
// that throws later can still be told apart from other bad taps (adversary r38).
// Key names of each data copy, in the source object's own order, as observed once.
const observedKeys = new WeakMap<object, string[]>()

export function snapshot(response: unknown, seen: { identifier?: string; date?: number } = {}): unknown {
  const reads = new Map<object, Map<string, unknown>>()
  const keyNames = new Map<object, string[]>()
  const get = (from: Record<string, unknown>, key: string): unknown => {
    let memo = reads.get(from)
    if (!memo) {
      memo = new Map()
      reads.set(from, memo)
    }
    if (!memo.has(key)) {
      memo.set(key, from[key])
    }
    const value = memo.get(key)
    if (key === 'identifier' && typeof value === 'string') {
      seen.identifier = value
    } else if (key === 'date' && typeof value === 'number' && Number.isFinite(value)) {
      seen.date = value
    }
    return value
  }
  // defineProperty, so a key named "__proto__" stays plain data instead of setting the prototype.
  const put = (out: Record<string, unknown>, key: string, value: unknown, enumerable = true) =>
    Object.defineProperty(out, key, { configurable: true, enumerable, value, writable: true })
  const copyOf = (from: unknown, keys: readonly string[], namesOnly = false): unknown => {
    if (!isObject(from)) {
      // A primitive is safe to read again. An array or function where an object belongs is a wrong-type
      // container either way; a marker replaces it, so nothing reads its properties later (adversary r32).
      return (typeof from === 'object' && from !== null) || typeof from === 'function' ? NOT_AN_OBJECT : from
    }
    const out: Record<string, unknown> = {}
    let names: string[] | undefined
    if (namesOnly) {
      // Key names are observed once per object too (adversary r37): a shared object lists the same keys.
      names = keyNames.get(from)
      if (!names) {
        names = Object.keys(from)
        keyNames.set(from, names)
      }
      for (const k of names) {
        put(out, k, undefined) // the name only; the value is not read
      }
      // A plain object puts integer-like names first, so the source's own order is kept beside it for
      // the diagnostic (adversary r42).
      observedKeys.set(out, [...names])
    }
    for (const k of keys) {
      const v = get(from, k)
      if (v !== undefined) {
        // A used value whose name the source does not list as its own enumerable key (inherited or
        // non-enumerable) is kept non-enumerable, so the diagnostic's key list stays the source's own
        // (Codex day1 r8 F1). The app reads it by name either way.
        put(out, k, v, names === undefined || names.includes(k))
      }
    }
    return out
  }
  // body is read only where the app uses it: in remoteMessage.data (adversary r34).
  const data = (d: unknown, keys: readonly string[]) => copyOf(d, keys, true)
  const res = copyOf(response, ['actionIdentifier', 'notification'])
  if (!isObject(res)) {
    return res
  }
  res.notification = copyOf(res.notification, ['date', 'request'])
  if (isObject(res.notification)) {
    res.notification.request = copyOf(res.notification.request, ['identifier', 'content', 'trigger'])
  }
  const request: unknown = isObject(res.notification) ? res.notification.request : undefined
  if (isObject(request)) {
    request.content = copyOf(request.content, ['data'])
    if (isObject(request.content)) {
      request.content.data = data(request.content.data, ['eventId', 'pushId'])
    }
    request.trigger = copyOf(request.trigger, ['remoteMessage'])
    if (isObject(request.trigger)) {
      request.trigger.remoteMessage = copyOf(request.trigger.remoteMessage, ['data'])
      if (isObject(request.trigger.remoteMessage)) {
        request.trigger.remoteMessage.data = data(request.trigger.remoteMessage.data, ['eventId', 'pushId', 'body'])
      }
    }
  }
  return res
}

const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v)
const absentOr = (v: unknown, ok: (v: unknown) => boolean) => v == null || ok(v)

export function dataContainersOk(response: Tapped | null | undefined): boolean {
  // The envelopes too: optional chaining would read a number or string there as "no data" and let
  // another place's eventId through.
  // The response itself first: null, undefined, a string, number or array has nothing to read at all.
  if (!isObject(response)) {
    return false
  }
  const notification: unknown = response?.notification
  const request: unknown = response?.notification?.request
  const content: unknown = response?.notification?.request?.content
  if (!absentOr(notification, isObject) || !absentOr(request, isObject) || !absentOr(content, isObject)) {
    return false
  }
  const trigger: unknown = response?.notification?.request?.trigger
  if (!absentOr(response?.notification?.request?.content?.data, isObject) || !absentOr(trigger, isObject)) {
    return false
  }
  const remote: unknown = (trigger as { remoteMessage?: unknown } | null | undefined)?.remoteMessage
  if (!absentOr(remote, isObject)) {
    return false
  }
  const data: unknown = (remote as { data?: unknown } | null | undefined)?.data
  if (!absentOr(data, isObject)) {
    return false
  }
  return absentOr((data as { body?: unknown } | null | undefined)?.body, (b) => isObject(parseBody(b)))
}

// The action as received: its text, missing, or present with another type (named by its JS type,
// never its value), so the diagnostic never shows a value that was not sent.
export type ActionSeen = { value: string } | { missing: true } | { malformedType: string }

// Keys only (never values) for the on-screen diagnostic.
export function describeResponse(response: Tapped | null | undefined): {
  action: ActionSeen | null // null: the response is not an object, so the action is unknown
  contentKeys: string[] | null // null: present but not an object (shown as unknown, never as none)
  remoteKeys: string[] | null
} {
  if (!isObject(response)) {
    return { action: null, contentKeys: null, remoteKeys: null } // nothing could be read
  }
  return {
    action: actionSeen(response?.actionIdentifier),
    contentKeys: keysOf(along(response, ['notification', 'request', 'content', 'data'])),
    remoteKeys: keysOf(along(response, ['notification', 'request', 'trigger', 'remoteMessage', 'data'])),
  }
}

// Follows a path of envelopes. An envelope that is present but not an object makes the end unreadable
// (WRONG_TYPE, shown as unknown); a missing one means the data is absent (shown as none).
const WRONG_TYPE = Symbol('wrong type')
function along(root: unknown, path: string[]): unknown {
  let at: unknown = root
  for (const key of path) {
    if (at == null) {
      return undefined
    }
    if (!isObject(at)) {
      return WRONG_TYPE
    }
    at = (at as Record<string, unknown>)[key]
  }
  return at
}

function actionSeen(action: unknown): ActionSeen {
  if (typeof action === 'string') {
    return { value: action }
  }
  return action == null ? { missing: true } : { malformedType: Array.isArray(action) ? 'array' : typeof action }
}

function keysOf(container: unknown): string[] | null {
  if (container == null) {
    return []
  }
  return isObject(container) ? (observedKeys.get(container) ?? Object.keys(container as object)) : null
}
