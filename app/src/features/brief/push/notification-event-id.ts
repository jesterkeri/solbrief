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

// Only a non-empty string counts as found; anything else falls through to the next place (and,
// if nowhere has one, to 'none', which the caller reports as "Event not found").
function pick(obj: unknown, field: string): string | undefined {
  const v = obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[field] : undefined
  return typeof v === 'string' && v !== '' ? v : undefined
}

function findField(
  response: Tapped | null | undefined,
  field: string,
): { value: string | undefined; source: EventIdSource } {
  const request = response?.notification?.request
  const fromContent = pick(request?.content?.data, field)
  if (fromContent !== undefined) {
    return { source: 'content.data', value: fromContent }
  }
  const remote = (request?.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | undefined)?.remoteMessage
  const fromRemote = pick(remote?.data, field)
  if (fromRemote !== undefined) {
    return { source: 'remoteMessage.data', value: fromRemote }
  }
  const body = remote?.data?.body
  if (typeof body === 'string') {
    try {
      const fromBody = pick(JSON.parse(body), field)
      if (fromBody !== undefined) {
        return { source: 'remoteMessage.data.body', value: fromBody }
      }
    } catch {
      // not JSON: nothing here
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
