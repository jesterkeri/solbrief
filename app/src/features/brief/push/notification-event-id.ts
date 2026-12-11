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

// The first place that has the field decides. A place has it when the value is anything but null or
// undefined; only a non-empty string there is a value, so a wrong type or an empty string makes the
// field invalid instead of falling through to a different value somewhere else.
type Found = { has: false } | { has: true; value: string | undefined }

function pick(obj: unknown, field: string): Found {
  const v = obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[field] : undefined
  if (v == null) {
    return { has: false }
  }
  return { has: true, value: typeof v === 'string' && v !== '' ? v : undefined }
}

function findField(
  response: Tapped | null | undefined,
  field: string,
): { value: string | undefined; source: EventIdSource } {
  const request = response?.notification?.request
  const fromContent = pick(request?.content?.data, field)
  if (fromContent.has) {
    return { source: 'content.data', value: fromContent.value }
  }
  const remote = (request?.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | undefined)?.remoteMessage
  const fromRemote = pick(remote?.data, field)
  if (fromRemote.has) {
    return { source: 'remoteMessage.data', value: fromRemote.value }
  }
  const body = remote?.data?.body
  if (typeof body === 'string') {
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    } catch {
      parsed = undefined // not JSON: nothing here
    }
    const fromBody = pick(parsed, field)
    if (fromBody.has) {
      return { source: 'remoteMessage.data.body', value: fromBody.value }
    }
  }
  return { source: 'none', value: undefined }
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
