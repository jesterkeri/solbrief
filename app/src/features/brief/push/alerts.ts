import { useEffect, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { createMMKV, type MMKV } from 'react-native-mmkv'

import { API_URL } from '@/features/brief/data/brief-api'
import { rankerProfile, type Profile } from '@/features/brief/data/profile'
import { $profile, store, useProfile } from '@/features/brief/data/profile-store'
import { registerForPushNotifications } from '@/features/brief/push/push-notifications'
import { within } from '@/features/brief/push/within'

// Alerts on this phone. Turning them on sends the push token and the answers the ranker uses (never the
// name) to POST /devices; the backend's push sender then ranks for this phone. Turning them off deletes
// that row (DELETE /devices). Off until the user asks: nothing is sent before that.
export type Alerts = {
  on: boolean
  token: string | null
  // Other tokens of this phone the backend may still hold (an answer that was lost, a replaced token): kept
  // until the backend confirms each one is deleted (adversary pa1, lost-registration).
  stale?: string[]
  // The user asked to turn alerts off and the backend has not confirmed it: kept through restarts, so no
  // update ever registers this phone again before that (Codex alerts r1 F2).
  leaving?: boolean
  // The user answered the offer on the feed (either way), so it is not shown again.
  asked: boolean
  // Why the backend may hold older answers, or why Android will not show alerts; null when all is well.
  problem: string | null
}

const OFF: Alerts = { asked: false, on: false, problem: null, token: null }
const KEY = 'alerts:v1'
let disk: MMKV | undefined
const storage = () => (disk ??= createMMKV({ id: 'solbrief-alerts' }))

function load(): Alerts {
  try {
    const s = storage().getString(KEY)
    const o = s ? (JSON.parse(s) as Partial<Alerts> | null) : null
    const token = typeof o?.token === 'string' ? o.token : null
    const stale = Array.isArray(o?.stale) ? o.stale.filter((t) => typeof t === 'string') : []
    const on = o?.on === true && !!token
    return { asked: o?.asked === true, leaving: o?.leaving === true, on, problem: null, stale, token }
  } catch {
    return OFF
  }
}

export const $alerts = store<Alerts>(load())
export const useAlerts = (): Alerts => useSyncExternalStore($alerts.subscribe, $alerts.get)

// The backend may still hold this phone although the user does not want it to: the app never says Off then.
export const removalPending = (a: Alerts) => !!a.leaving || (!a.on && !!a.stale?.length)

// False when the phone could not store it: the change then lasts only until the app closes.
function save(next: Partial<Alerts>): boolean {
  const v = { ...$alerts.get(), ...next }
  $alerts.set(v)
  try {
    storage().set(KEY, JSON.stringify(v))
    return true
  } catch {
    return false
  }
}

const TIMEOUT_MS = 15_000
const NOT_SAVED = 'This phone could not save the alert setting. Free some space and try again.'

// When each request was made. A request the app gave up on can still reach the backend after a later one;
// the backend ignores a registration older than this phone's last removal (Codex alerts r1 F1).
let lastSent = 0
const sentAt = () => String((lastSent = Math.max(lastSent + 1, Date.now())))

async function devices(method: 'POST' | 'DELETE', body: unknown): Promise<void> {
  if (!API_URL) throw new Error('This build has no backend address, so it cannot set up alerts.')
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${API_URL}/devices`, {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-sent-at': sentAt() },
      method,
      signal: stop.signal,
    })
  } catch {
    throw new Error('We could not reach the server. Check your connection and try again.')
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 503) throw new Error('Alerts are full right now. Your brief still works in the app.')
  if (res.status === 409) throw new Error('The server is still finishing your last change. Try again in 10 minutes.')
  if (!res.ok) {
    const what = method === 'POST' ? 'set up alerts' : 'remove this phone'
    throw new Error(`The server answered ${res.status} and could not ${what}. Try again in a moment.`)
  }
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

// One request at a time, in the order asked: an update still in flight can never land after the DELETE that
// turns alerts off and register the phone again.
let queue: Promise<unknown> = Promise.resolve()
function inOrder<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job)
  queue = run.catch(() => undefined)
  return run
}

const pushToken = (ms: number, asked: ReturnType<typeof registerForPushNotifications>) =>
  within(ms, 'The notification service did not answer. Check your connection and try again.', asked).catch(
    (e: unknown) => ({ message: messageOf(e), status: 'error' as const }),
  )

// Each returns null when it worked, or what to tell the user.
export const turnOnAlerts = (profile: Profile): Promise<string | null> =>
  inOrder(async () => {
    // Longer than anyone needs to answer Android's question, but never for ever.
    const r = await pushToken(90_000, registerForPushNotifications())
    if (r.status === 'error') return r.message
    try {
      await register(profile, r.token, { asked: true, leaving: false, on: true, problem: null, token: r.token })
    } catch (e) {
      save({ on: false, token: null })
      await removeStale().catch(() => undefined)
      return messageOf(e)
    }
    return null
  })

const staleTokens = () => $alerts.get().stale ?? []
const withStale = (t: string | null) => [...new Set([...staleTokens(), ...(t ? [t] : [])])]
const withoutStale = (t: string) => staleTokens().filter((x) => x !== t)

// The token is on disk before the request, because the answer can be lost after the backend stored the phone,
// and without it a restarted app could never remove the phone: no saved token, no request (Codex alerts r1 F4).
// It leaves `stale` in the same write that records the result.
// `replaced` is this phone's earlier token, if Expo gave it a new one: it is kept there until it is removed.
async function register(profile: Profile, token: string, result: Partial<Alerts>, replaced: string | null = null) {
  const before = staleTokens()
  if (!save({ stale: withStale(token) })) {
    save({ stale: before })
    throw new Error(NOT_SAVED)
  }
  await devices('POST', { profile: rankerProfile(profile), token })
  const stale = [...new Set([...withoutStale(token), ...(replaced && replaced !== token ? [replaced] : [])])]
  if (!save({ ...result, stale })) {
    save({ stale: withStale(token) })
    throw new Error(NOT_SAVED)
  }
}

async function removeStale() {
  for (const t of staleTokens()) {
    await devices('DELETE', { token: t })
    save({ stale: withoutStale(t) })
  }
}

// Off only once the backend confirmed every token of this phone is deleted.
async function finishOff(): Promise<string | null> {
  save({ stale: withStale($alerts.get().token) })
  try {
    await removeStale()
  } catch (e) {
    return messageOf(e)
  }
  return save({ asked: true, leaving: false, on: false, problem: null, token: null })
    ? null
    : 'Our server removed this phone, but this phone could not save that, so alerts may come back on when the app restarts. Free some space and try again.'
}

// The wish is kept before waiting for a turn, so closing the app meanwhile does not lose it.
export const turnOffAlerts = (): Promise<string | null> => {
  save({ leaving: true })
  return inOrder(finishOff)
}

export function declineAlerts() {
  save({ asked: true })
}

// Sends the current answers again: on every start (the token can change, and the backend drops a phone
// Expo says is gone), when the app is opened again, and whenever the answers change. Never shows a permission
// prompt. While alerts are off it only finishes a removal the backend has not confirmed.
export const syncAlerts = (): Promise<void> =>
  inOrder(async () => {
    const before = $alerts.get()
    const profile = $profile.get()
    if (before.leaving) return void (await finishOff())
    if (!before.on) return removeStale().catch(() => undefined)
    if (!profile.done) return
    const r = await pushToken(TIMEOUT_MS * 2, registerForPushNotifications({ ask: false }))
    // Asked to turn off meanwhile: that removal is next in the queue, so nothing is registered before it.
    if ($alerts.get().leaving) return
    if (r.status === 'error') return void save({ problem: r.message })
    try {
      // A replaced token is removed, so this phone is never two phones to the sender.
      await register(profile, r.token, { problem: null, token: r.token }, before.token)
      await removeStale().catch(() => undefined)
    } catch (e) {
      save({ problem: messageOf(e) })
    }
  })

export function useAlertsSync() {
  const { on } = useAlerts()
  const profile = useProfile()
  useEffect(() => void syncAlerts(), [on, profile])
  // Opened again: whatever failed while offline, or while Android's permission was off, is tried again.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && ($alerts.get().problem || $alerts.get().leaving || staleTokens().length))
        void syncAlerts()
    })
    return () => sub.remove()
  }, [])
}
