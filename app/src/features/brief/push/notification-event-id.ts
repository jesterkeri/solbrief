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

// A place has the field when its value is anything but null or undefined; only a non-empty string
// there is a value. The first place that has it decides the source. The field is valid only if every
// place that has it holds the same non-empty string: a wrong type, an empty string, or data that
// disagrees between places makes it invalid (Expo copies one data object into each place, so a real
// push always agrees).
type Found = { has: false } | { has: true; value: string | undefined }

function pick(obj: unknown, field: string): Found {
  const v = obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[field] : undefined
  if (v == null) {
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

function findField(
  response: Tapped | null | undefined,
  field: string,
): { value: string | undefined; source: EventIdSource } {
  const request = response?.notification?.request
  const remote = (request?.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | undefined)?.remoteMessage
  const places: [Exclude<EventIdSource, 'none'>, Found][] = [
    ['content.data', pick(request?.content?.data, field)],
    ['remoteMessage.data', pick(remote?.data, field)],
    ['remoteMessage.data.body', pick(parseBody(remote?.data?.body), field)],
  ]
  const present = places.filter(
    (p): p is [Exclude<EventIdSource, 'none'>, { has: true; value: string | undefined }] => p[1].has,
  )
  if (present.length === 0) {
    return { source: 'none', value: undefined }
  }
  const [source, first] = present[0]
  const agree = present.every(([, found]) => found.value !== undefined && found.value === first.value)
  return { source, value: agree ? first.value : undefined }
}

export function eventIdFromResponse(response: Tapped | null | undefined): {
  eventId: string | undefined
  source: EventIdSource
} {
  const { source, value } = findField(response, 'eventId')
  return { eventId: value, source }
}

// Our backend gives every push its own pushId. A push without one (sent by hand) still works.
export function pushIdFromResponse(response: Tapped | null | undefined): string | undefined {
  return findField(response, 'pushId').value
}

// Keys only (never values) for the on-screen diagnostic.
export function describeResponse(response: Tapped | null | undefined): {
  action: string
  contentKeys: string[]
  remoteKeys: string[]
} {
  const request = response?.notification?.request
  const data = request?.content?.data
  const remote = (request?.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | undefined)?.remoteMessage
    ?.data
  return {
    action: typeof response?.actionIdentifier === 'string' ? response.actionIdentifier : 'none',
    contentKeys: data && typeof data === 'object' ? Object.keys(data) : [],
    remoteKeys: remote && typeof remote === 'object' ? Object.keys(remote) : [],
  }
}
