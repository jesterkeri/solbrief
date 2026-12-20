import { useQuery } from '@tanstack/react-query'

import { within } from '@/features/brief/push/within'

import { parseBrief, type Brief } from './brief-types'

// The backend's base URL, set at build time (EAS environment variable or app/.env). Not a secret: the
// API is public and holds no keys. Without it the app says so instead of showing stale or made-up data.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '')

// A connection can stall without closing, so a request and its body get this long, then say so with a way to retry.
const TIMEOUT_MS = 15_000
export class NotFound extends Error {}
// 429: the backend is out of upstream budget for now (token checker routes); worth a retry in a minute.
export class Busy extends Error {}
// 403 from our proxy: the backend's CoinGecko plan does not include this data (top holders need the Analyst plan).
export class NotOnPlan extends Error {}
// `signal`: the caller's cancel (a query React Query cancels). It stops the request itself, so a cancelled read never
// keeps a request open beside the next one (Codex discover r3, 2).
export async function getJson(
  path: string,
  what: string,
  signal?: AbortSignal,
): Promise<{ body: unknown; res: Response }> {
  const stop = new AbortController()
  if (signal?.aborted) stop.abort()
  else signal?.addEventListener('abort', () => stop.abort(), { once: true })
  const job = async () => {
    // Never from the phone's HTTP cache: the age of what it holds is not known here (Codex prices r3 F1).
    const res = await fetch(`${API_URL}${path}`, { headers: { 'cache-control': 'no-cache' }, signal: stop.signal })
    if (res.status === 404) throw new NotFound(`The server answered 404 for ${what}.`)
    if (res.status === 403) throw new NotOnPlan(`Sol Brief's CoinGecko plan does not include ${what}.`)
    if (res.status === 429) throw new Busy(`Too many lookups right now. Try ${what} again in a minute.`)
    if (!res.ok) throw new Error(`The server answered ${res.status} for ${what}.`)
    return { body: await res.json(), res }
  }
  try {
    return await within(TIMEOUT_MS, 'The server took too long to answer. Check your connection and try again.', job())
  } finally {
    stop.abort()
  }
}

export async function fetchBrief(query: string, replay: boolean): Promise<Brief> {
  if (!API_URL) throw new Error('This build has no backend address (EXPO_PUBLIC_API_URL), so it cannot load a brief.')
  const qs = replay ? (query ? `replay=1&${query}` : 'replay=1') : query
  const { body } = await getJson(`/brief${qs ? `?${qs}` : ''}`, 'your brief')
  return parseBrief(body)
}

// One stored event by its id, as a brief with only that event and no reasons: an alert can name an event that no
// brief shows any more (its deadline passed, or the answers changed since). Null when the backend has none.
export async function fetchEvent(id: string): Promise<Brief | null> {
  if (!API_URL) throw new Error('This build has no backend address (EXPO_PUBLIC_API_URL), so it cannot load the event.')
  const answer = await getJson(`/events?id=${encodeURIComponent(id)}`, 'this event').catch((e: unknown) => {
    if (e instanceof NotFound) return null
    throw e
  })
  if (!answer) return null
  const { event, now } = answer.body as { event?: unknown; now?: unknown }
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
