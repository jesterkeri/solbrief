import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Round 3. Same harness as adversary-push-r2.test.ts. Evidence for the library side:
// expo-notifications/android/.../service/delegates/ExpoNotificationLifecycleListener.kt:22-34 re-reads
// activity.intent.extras in onCreate with no savedInstanceState guard, so an activity restored after
// process death (Recents) re-emits the original FCM tap as getLastNotificationResponse() in a fresh JS
// context. The hook's only memory of handled taps is a useRef Set, which a new process does not have.
const stubs = `
const disk = new Map() // stands in for MMKV's file: outlives a simulated process restart
export const createMMKV = () => ({ getString: (k) => disk.get(k), set: (k, v) => { disk.set(k, v) } })
export const state = { listeners: [], navigations: [], alerts: [], last: null }
export const useSyncExternalStore = () => null
export const useRef = (v) => (state.ref ??= { current: v })
export const useEffect = (fn) => { state.cleanup = fn() }
export const useRouter = () => ({ navigate: (a) => state.navigations.push(a.params.id) })
export const useRootNavigationState = () => ({ key: 'k' })
export const getLastNotificationResponse = () => state.last
export const addNotificationResponseReceivedListener = (l) => { state.listeners.push(l); return { remove() {} } }
export const clearLastNotificationResponseAsync = () => Promise.resolve()
export const Alert = { alert: (...a) => state.alerts.push(a) }
`
const hooks = `
export async function resolve(spec, ctx, next) {
  if (spec === 'react' || spec === 'expo-notifications' || spec === 'expo-router' || spec === 'react-native' || spec === 'react-native-mmkv') {
    return { url: 'stub:all', shortCircuit: true }
  }
  if (spec.startsWith('@/')) {
    return next(new URL('../../../' + spec.slice(2) + '.ts', ${JSON.stringify(import.meta.url)}).href, ctx)
  }
  return next(spec, ctx)
}
export async function load(url, ctx, next) {
  if (url === 'stub:all') return { format: 'module', source: ${JSON.stringify(stubs)}, shortCircuit: true }
  return next(url, ctx)
}
`
register('data:text/javascript,' + encodeURIComponent(hooks))
const stubUrl: string = 'stub:all'
const stub = (await import(stubUrl)) as any
const { useNotificationDeepLink } = await import('./use-notification-deep-link.ts')

const fcmLaunchTap = {
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: {
    date: 1765000000000,
    request: { content: { data: { eventId: 'evt-1' } }, identifier: '0:1765000000000%abc' },
  },
}

test('the same launch tap replayed by a restored activity in a new process does not reopen the old card', () => {
  // Process 1: cold start from the tap, card opens once.
  stub.state.last = fcmLaunchTap
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, ['evt-1'])
  // Process death, user returns from Recents: fresh JS context (empty ref), native replays the same intent extras.
  stub.state.ref = undefined
  stub.state.navigations.length = 0
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, [])
})
