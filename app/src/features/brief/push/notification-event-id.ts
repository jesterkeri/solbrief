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
function pick(obj: unknown): string | undefined {
  const v = obj && typeof obj === 'object' ? (obj as Record<string, unknown>).eventId : undefined
  return typeof v === 'string' && v !== '' ? v : undefined
}

export function eventIdFromResponse(response: Tapped): { eventId: string | undefined; source: EventIdSource } {
  const request = response.notification?.request
  const fromContent = pick(request?.content?.data)
  if (fromContent !== undefined) {
    return { eventId: fromContent, source: 'content.data' }
  }
  const remote = (request?.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | undefined)?.remoteMessage
  const fromRemote = pick(remote?.data)
  if (fromRemote !== undefined) {
    return { eventId: fromRemote, source: 'remoteMessage.data' }
  }
  const body = remote?.data?.body
  if (typeof body === 'string') {
    try {
      const fromBody = pick(JSON.parse(body))
      if (fromBody !== undefined) {
        return { eventId: fromBody, source: 'remoteMessage.data.body' }
      }
    } catch {
      // not JSON: no eventId here
    }
  }
  return { eventId: undefined, source: 'none' }
}

// Keys only (never values) for the on-screen diagnostic.
export function describeResponse(response: Tapped): { action: string; contentKeys: string[]; remoteKeys: string[] } {
  const request = response.notification?.request
  const data = request?.content?.data
  const remote = (request?.trigger as { remoteMessage?: { data?: Record<string, unknown> } } | undefined)?.remoteMessage?.data
  return {
    action: response.actionIdentifier ?? 'none',
    contentKeys: data && typeof data === 'object' ? Object.keys(data) : [],
    remoteKeys: remote && typeof remote === 'object' ? Object.keys(remote) : [],
  }
}
