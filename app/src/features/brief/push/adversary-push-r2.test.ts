import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Round 2. Drives the real use-notification-deep-link.ts with stubbed react, expo-notifications, expo-router,
// react-native and the '@/' alias, via a resolve/load hook.
const stubs = `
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
  if (spec === 'react' || spec === 'expo-notifications' || spec === 'expo-router' || spec === 'react-native') {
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

const tap = (data: unknown) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { date: 1, request: { content: { data }, identifier: 'id-1' } },
})

// A push sender controls the JSON `data`. JSON.parse of {"eventId":{"toString":1}} gives an object whose
// toString is not callable, so String(eventId) throws "Cannot convert object to primitive value".
test('a payload whose eventId is {"toString":1} does not crash the tap handler', () => {
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  const data = JSON.parse('{"eventId":{"toString":1}}')
  assert.doesNotThrow(() => listener(tap(data)))
  assert.deepEqual(stub.state.navigations, [])
  assert.equal(stub.state.alerts.length, 1)
})

test('the same payload as a cold-start tap (getLastNotificationResponse) does not crash the effect', () => {
  stub.state.listeners.length = 0
  stub.state.alerts.length = 0
  stub.state.ref = undefined
  stub.state.last = tap(JSON.parse('{"eventId":{"toString":1}}'))
  assert.doesNotThrow(() => useNotificationDeepLink())
  assert.equal(stub.state.alerts.length, 1)
})
