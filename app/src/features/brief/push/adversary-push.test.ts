import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Drives the real use-notification-deep-link.ts with stubbed react, expo-notifications, expo-router,
// react-native and the '@/' alias, via a resolve/load hook.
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

// A variable specifier: the stub exists only through the loader hook above, not on disk.
const stubUrl: string = 'stub:all'
const stub = (await import(stubUrl)) as any
const { useNotificationDeepLink } = await import('./use-notification-deep-link.ts')

const tap = (identifier: string | null, eventId: string) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { request: { content: { data: { eventId } }, identifier } },
})

test('two different pushes that share an Android notification id both open their own card', () => {
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  // FirebaseMessagingDelegate.kt:129 uses data["tag"] as the identifier, so two pushes can share it
  listener(tap('same-tag', 'event_a'))
  listener(tap('same-tag', 'event_b'))
  assert.deepEqual(stub.state.navigations, ['event_a', 'event_b'])
})

test('two pushes without a message id (identifier null) both open their own card', () => {
  stub.state.navigations.length = 0
  stub.state.listeners.length = 0
  stub.state.ref = undefined
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  listener(tap(null, 'event_c'))
  listener(tap(null, 'event_d'))
  assert.deepEqual(stub.state.navigations, ['event_c', 'event_d'])
})
