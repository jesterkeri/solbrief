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
  // How many changes this phone has asked the backend for. Each request carries the next number, and the backend
  // refuses one that is not higher than the last it applied, so a late one never undoes a newer one.
  change?: number
  // The setting on disk could not be read, so nobody knows yet whether alerts are on (Codex alerts r2 F4).
  unread?: boolean
  // It was read and makes no sense, so reading it again will not help: only a removal settles it (Codex alerts r3 F9).
  damaged?: boolean
  // Why the backend may hold older answers, or why Android will not show alerts; null when all is well.
  problem: string | null
}

const OFF: Alerts = { asked: false, on: false, problem: null, token: null }
const KEY = 'alerts:v1'
let disk: MMKV | undefined
const storage = () => (disk ??= createMMKV({ id: 'solbrief-alerts' }))

function load(): Alerts {
  let s: string | undefined
  try {
    s = storage().getString(KEY)
  } catch {
    return { ...OFF, unread: true }
  }
  try {
    if (s === undefined) return OFF
    const o = JSON.parse(s) as Partial<Alerts> | null
    if (typeof o !== 'object' || o === null || Array.isArray(o)) throw new Error('not a record')
    const token = typeof o.token === 'string' ? o.token : null
    const stale = Array.isArray(o.stale) ? o.stale.filter((t) => typeof t === 'string') : []
    const on = o.on === true && !!token
    const change = Number.isSafeInteger(o.change) ? o.change : 0
    return { asked: o.asked === true, change, leaving: o.leaving === true, on, problem: null, stale, token }
  } catch {
    return { ...OFF, damaged: true, unread: true }
  }
}

export const $alerts = store<Alerts>(load())
export const useAlerts = (): Alerts => useSyncExternalStore($alerts.subscribe, $alerts.get)

// The backend may still hold this phone although the user does not want it to: the app never says Off then.
export const removalPending = (a: Alerts) => !!a.leaving || (!a.on && !!a.stale?.length)

// False while the setting on disk cannot be read: it may hold a phone the backend still has, so it is tried again
// before anything is sent or written over it.
function readable(): boolean {
  if (!$alerts.get().unread) return true
  const v = load()
  if (v.unread) return false
  $alerts.set({ ...v, asked: v.asked || $alerts.get().asked })
  return true
}

// False when the phone could not store it: the change then lasts only until the app closes.
function save(next: Partial<Alerts>): boolean {
  const known = readable()
  const v = { ...$alerts.get(), ...next }
  $alerts.set(v)
  if (!known) return false
  try {
    storage().set(KEY, JSON.stringify(v))
    return true
  } catch {
    return false
  }
}

const TIMEOUT_MS = 15_000
const NOT_SAVED = 'This phone could not save the alert setting. Free some space and try again.'

const NOT_READ = 'This phone could not read the alert setting. Try again in a moment, or restart the app.'
const NOT_DELIVERED =
  'Our last alert may not have reached this phone. Your brief shows what matters now, and the next alert is sent as usual.'

// The backend removed this phone and this phone does not know it: its last save failed (Codex alerts r2 F3).
class RemovedEarlier extends Error {}

type Answer = { after?: unknown; lastAlertFailed?: unknown; registered?: unknown } | null

async function devices(method: 'POST' | 'DELETE', body: unknown, update = false, again = true): Promise<Answer> {
  if (!API_URL) throw new Error('This build has no backend address, so it cannot set up alerts.')
  // The number is on disk before a registration is sent. A removal goes out even when it cannot be saved.
  const change = ($alerts.get().change ?? 0) + 1
  if (!save({ change }) && method === 'POST') throw new Error(NOT_SAVED)
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS)
  let res: Response
  let answer: Answer
  try {
    res = await fetch(`${API_URL}/devices`, {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-change': String(change) },
      method,
      signal: stop.signal,
    })
    // An answer with no readable body still has its status.
    answer = await Promise.resolve()
      .then(() => res.json() as Promise<Answer>)
      .catch(() => null)
  } catch {
    throw new Error('We could not reach the server. Check your connection and try again.')
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 503) throw new Error('Alerts are full right now. Your brief still works in the app.')
  if (res.status === 409) {
    // The backend has a higher number from this phone: go on from there.
    if (Number.isSafeInteger(answer?.after)) save({ change: Math.max(change, answer?.after as number) })
    if (update && answer?.registered === false) throw new RemovedEarlier()
    if (again) return devices(method, body, update, false)
  }
  if (res.status === 202)
    throw new Error('An alert is being sent right now. Tap again in a minute to finish turning off.')
  if (!res.ok) {
    const what = method === 'POST' ? 'set up alerts' : 'remove this phone'
    throw new Error(`The server answered ${res.status} and could not ${what}. Try again in a moment.`)
  }
  return answer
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

// Expo writes one phone's token in two ways; the backend keeps one of them, so the app does too and never takes the
// other for a replaced token.
const pushToken = (ms: number, asked: ReturnType<typeof registerForPushNotifications>) =>
  within(ms, 'The notification service did not answer. Check your connection and try again.', asked)
    .then((r) =>
      r.status === 'error' ? r : { ...r, token: r.token.replace(/^ExpoPushToken\[/, 'ExponentPushToken[') },
    )
    .catch((e: unknown) => ({ message: messageOf(e), status: 'error' as const }))

// Each returns null when it worked, or what to tell the user.
export const turnOnAlerts = (profile: Profile): Promise<string | null> =>
  inOrder(async () => {
    if (!readable()) return NOT_READ
    // Longer than anyone needs to answer Android's question, but never for ever.
    const r = await pushToken(90_000, registerForPushNotifications())
    if (r.status === 'error') return r.message
    try {
      await register(profile, r.token, { asked: true, leaving: false, on: true, token: r.token })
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
  const update = $alerts.get().on
  const before = staleTokens()
  if (!save({ stale: withStale(token) })) {
    save({ stale: before })
    throw new Error(NOT_SAVED)
  }
  // The server refuses a new token of a phone it was told to turn off (Codex alerts r3 F3).
  const replaces = update && replaced && replaced !== token ? replaced : undefined
  const answer = await devices('POST', { profile: rankerProfile(profile), replaces, token }, update)
  const problem = answer?.lastAlertFailed === true ? NOT_DELIVERED : null
  const stale = [...new Set([...withoutStale(token), ...(replaced && replaced !== token ? [replaced] : [])])]
  if (!save({ ...result, problem, stale })) {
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

// The wish is kept before waiting for a turn, so closing the app meanwhile does not lose it. If it cannot be kept,
// the person is told at once that closing the app would lose it (Codex alerts r2 F3).
export const turnOffAlerts = async (): Promise<string | null> => {
  if (!readable()) return NOT_READ
  const kept = save({ leaving: true })
  const failed = await inOrder(finishOff)
  return failed && !kept && removalPending($alerts.get())
    ? `${failed} This phone could not save that you want alerts off, so keep the app open until it says Off.`
    : failed
}

export const readAlertsAgain = async (): Promise<string | null> => {
  await syncAlerts()
  if ($alerts.get().damaged) return inOrder(startOver)
  return $alerts.get().unread ? NOT_READ : null
}

// The saved setting is damaged, so this phone may be registered or not: it is removed, and then alerts are Off.
async function startOver(): Promise<string | null> {
  const r = await pushToken(TIMEOUT_MS * 2, registerForPushNotifications({ ask: false }))
  if (r.status === 'error') return r.message
  $alerts.set({ ...OFF, asked: true, leaving: true, token: r.token })
  return finishOff()
}

export function declineAlerts() {
  save({ asked: true })
}

// Sends the current answers again: on every start (the token can change, and the backend drops a phone
// Expo says is gone), when the app is opened again, and whenever the answers change. Never shows a permission
// prompt. While alerts are off it only finishes a removal the backend has not confirmed.
let lastSync = 0
const SYNC_AGAIN_MS = 30 * 60_000
// How often an app left open asks, so a refused alert is said without leaving it (Codex alerts r3 F8).
const WHILE_OPEN_MS = 10 * 60_000
export const syncAlerts = (): Promise<void> =>
  inOrder(async () => {
    if (!readable()) return
    lastSync = Date.now()
    const before = $alerts.get()
    const profile = $profile.get()
    // A removal that fails again says why in Settings (Codex alerts r3 F7).
    if (before.leaving) {
      const failed = await finishOff()
      return void (failed && save({ problem: failed }))
    }
    if (!before.on) {
      const failed = await removeStale().then(() => null, messageOf)
      return void (failed !== before.problem && save({ problem: failed }))
    }
    if (!profile.done) return
    const r = await pushToken(TIMEOUT_MS * 2, registerForPushNotifications({ ask: false }))
    // Asked to turn off meanwhile: that removal is next in the queue, so nothing is registered before it.
    if ($alerts.get().leaving) return
    if (r.status === 'error') return void save({ problem: r.message })
    try {
      // A replaced token is removed, so this phone is never two phones to the sender.
      await register(profile, r.token, { token: r.token }, before.token)
      await removeStale().catch(() => undefined)
    } catch (e) {
      if (!(e instanceof RemovedEarlier)) return void save({ problem: messageOf(e) })
      save({ on: false, stale: withStale(before.token), token: null })
      await removeStale().catch(() => undefined)
    }
  })

export function useAlertsSync() {
  const { on } = useAlerts()
  const profile = useProfile()
  useEffect(() => void syncAlerts(), [on, profile])
  // Opened again: whatever failed while offline, or while Android's permission was off, is tried again, and an app
  // that stays open for days still renews its registration and hears about a refused alert.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const { leaving, on, problem, unread } = $alerts.get()
      const due = on && Math.abs(Date.now() - lastSync) > SYNC_AGAIN_MS
      if (state === 'active' && (problem || leaving || unread || due || staleTokens().length)) void syncAlerts()
    })
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && ($alerts.get().on || removalPending($alerts.get()))) void syncAlerts()
    }, WHILE_OPEN_MS)
    return () => {
      sub.remove()
      clearInterval(timer)
    }
  }, [])
}
