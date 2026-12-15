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
    return { asked: o?.asked === true, on: o?.on === true && !!token, problem: null, stale, token }
  } catch {
    return OFF
  }
}

export const $alerts = store<Alerts>(load())
export const useAlerts = (): Alerts => useSyncExternalStore($alerts.subscribe, $alerts.get)

function save(next: Partial<Alerts>) {
  const v = { ...$alerts.get(), ...next }
  $alerts.set(v)
  try {
    storage().set(KEY, JSON.stringify(v))
  } catch {
    // Alerts still work for this session; the backend keeps the phone until it is turned off.
  }
}

const TIMEOUT_MS = 15_000

async function devices(method: 'POST' | 'DELETE', body: unknown): Promise<void> {
  if (!API_URL) throw new Error('This build has no backend address, so it cannot set up alerts.')
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${API_URL}/devices`, {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      method,
      signal: stop.signal,
    })
  } catch {
    throw new Error('We could not reach the server. Check your connection and try again.')
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 503) throw new Error('Alerts are full right now. Your brief still works in the app.')
  if (!res.ok) throw new Error(`The server answered ${res.status} when setting up alerts.`)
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

// Each returns null when it worked, or what to tell the user.
export const turnOnAlerts = (profile: Profile): Promise<string | null> =>
  inOrder(async () => {
    const r = await registerForPushNotifications()
    if (r.status === 'error') return r.message
    try {
      await register(profile, r.token)
    } catch (e) {
      await removeStale().catch(() => undefined)
      return messageOf(e)
    }
    save({ asked: true, on: true, problem: null, token: r.token })
    return null
  })

const staleTokens = () => $alerts.get().stale ?? []
const addStale = (t: string) => save({ stale: [...new Set([...staleTokens(), t])] })
const dropStale = (t: string) => save({ stale: staleTokens().filter((x) => x !== t) })

// Noted before the request, because its answer can be lost after the backend stored the phone.
async function register(profile: Profile, token: string) {
  addStale(token)
  await devices('POST', { profile: rankerProfile(profile), token })
  dropStale(token)
}

async function removeStale() {
  for (const t of staleTokens()) {
    await devices('DELETE', { token: t })
    dropStale(t)
  }
}

export const turnOffAlerts = (): Promise<string | null> =>
  inOrder(async () => {
    const { token } = $alerts.get()
    try {
      if (token) addStale(token)
      await removeStale()
    } catch (e) {
      return messageOf(e)
    }
    save({ asked: true, on: false, problem: null, token: null })
    return null
  })

export const declineAlerts = () => save({ asked: true })

// Sends the current answers again: on every start (the token can change, and the backend drops a phone
// Expo says is gone), when the app is opened again, and whenever the answers change. Never shows a permission
// prompt. While alerts are off it only finishes a removal the backend has not confirmed.
export const syncAlerts = (): Promise<void> =>
  inOrder(async () => {
    const before = $alerts.get()
    const profile = $profile.get()
    if (!before.on) return removeStale().catch(() => undefined)
    if (!profile.done) return
    const r = await within(
      TIMEOUT_MS * 2,
      'The notification service did not answer. Check your connection and try again.',
      registerForPushNotifications({ ask: false }),
    ).catch((e: unknown) => ({ message: messageOf(e), status: 'error' as const }))
    if (r.status === 'error') return save({ problem: r.message })
    try {
      await register(profile, r.token)
      // A replaced token is removed, so this phone is never two phones to the sender.
      if (before.token && before.token !== r.token) addStale(before.token)
      save({ problem: null, token: r.token })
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
      if (state === 'active' && ($alerts.get().problem || staleTokens().length)) void syncAlerts()
    })
    return () => sub.remove()
  }, [])
}
