import { useQuery } from '@tanstack/react-query'

import { parseBrief, type Brief } from './brief-types'

// The backend's base URL, set at build time (EAS environment variable or app/.env). Not a secret: the
// API is public and holds no keys. Without it the app says so instead of showing stale or made-up data.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '')

export async function fetchBrief(query: string, replay: boolean): Promise<Brief> {
  if (!API_URL) throw new Error('This build has no backend address (EXPO_PUBLIC_API_URL), so it cannot load a brief.')
  const qs = replay ? (query ? `replay=1&${query}` : 'replay=1') : query
  const res = await fetch(`${API_URL}/brief${qs ? `?${qs}` : ''}`)
  if (!res.ok) throw new Error(`The server answered ${res.status} for your brief.`)
  return parseBrief(await res.json())
}

// One stored event by its id, as a brief with only that event and no reasons: an alert can name an event that no
// brief shows any more (its deadline passed, or the answers changed since). Null when the backend has none.
export async function fetchEvent(id: string): Promise<Brief | null> {
  if (!API_URL) throw new Error('This build has no backend address (EXPO_PUBLIC_API_URL), so it cannot load the event.')
  const res = await fetch(`${API_URL}/events?id=${encodeURIComponent(id)}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`The server answered ${res.status} for this event.`)
  const { event, now } = (await res.json()) as { event?: unknown; now?: unknown }
  return parseBrief({ items: [{ event, reasons: [] }], now })
}

export const briefKey = (query: string, replay: boolean) => ['brief', replay ? 'replay' : 'live', query] as const

export function useBrief(query: string, replay: boolean, enabled = true) {
  return useQuery({
    enabled,
    queryFn: () => fetchBrief(query, replay),
    queryKey: briefKey(query, replay),
    // A replay never changes; the live brief is refreshed on pull and every 5 minutes while open.
    refetchInterval: replay ? false : 5 * 60_000,
    staleTime: replay ? Infinity : 30_000,
  })
}
