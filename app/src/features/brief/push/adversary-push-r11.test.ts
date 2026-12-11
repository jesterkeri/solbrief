import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary round 11. Coverage gaps found by mutation: each test below passes on the current code and
// fails when the behaviour it names is removed. Harness from adversary-push-r10.test.ts, except that
// useSyncExternalStore reads its snapshot (so the diagnostic can be read) and the disk is shared.
const stubs = `
export const disk = new Map()
export const createMMKV = () => ({ getString: (k) => disk.get(k), set: (k, v) => { disk.set(k, v) } })
export const state = { listeners: [], navigations: [], alerts: [], last: null }
export const useSyncExternalStore = (sub, get) => get()
export const useRef = (v) => (state.ref ??= { current: v })
export const useEffect = (fn) => { state.cleanup = fn() }
export const useRouter = () => ({ navigate: (a) => { if (state.throwNext) { state.throwNext = false; throw new Error('navigator busy') } state.navigations.push(a.params.id) } })
export const useRootNavigationState = () => ({ key: 'k' })
export const getLastNotificationResponse = () => state.last
export const addNotificationResponseReceivedListener = (l) => { state.listeners.push(l); return { remove() {} } }
export const clearLastNotificationResponseAsync = () => { state.last = null; return Promise.resolve() }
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
const { useLastTap } = await import('./last-tap.ts')

const tap = (eventId: unknown, identifier: string, date = 1765000000000) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { date, request: { content: { data: { eventId } }, identifier } },
})

function freshProcess() {
  stub.state.ref = undefined
  stub.state.listeners.length = 0
  stub.state.navigations.length = 0
  stub.state.alerts.length = 0
  stub.state.last = null
}

test('two hand-sent pushes (no pushId) that differ only in notification identifier each open the card', () => {
  freshProcess()
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  listener(tap('evt-a', 'msg-1'))
  listener(tap('evt-a', 'msg-2'))
  assert.deepEqual(stub.state.navigations, ['evt-a', 'evt-a'])
})

test('a tap handled by an earlier process is not acted on again by a new process reading the same disk', async () => {
  freshProcess()
  useNotificationDeepLink()
  stub.state.listeners[0](tap('evt-old', 'msg-old'))
  assert.deepEqual(stub.state.navigations, ['evt-old'])
  // New process: handled-taps is loaded again (empty in-memory set), the disk record is kept.
  const reloadedUrl: string = './handled-taps.ts?new-process'
  const reloaded = (await import(reloadedUrl)) as typeof import('./handled-taps.ts')
  assert.equal(
    reloaded.wasHandled(JSON.stringify(['msg-old', 1765000000000, 'evt-old', null])),
    true,
    'the disk record alone must mark an old tap as handled',
  )
})

test('the diagnostic says "opened event card" after an open, "invalid event id" after a bad id, and the failure after a throw', () => {
  freshProcess()
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  listener(tap('evt-ok', 'm-1'))
  assert.equal(useLastTap()?.result, 'opened event card')
  listener(tap('bad id', 'm-2'))
  assert.equal(useLastTap()?.result, 'invalid event id')
  stub.state.throwNext = true
  listener(tap('evt-x', 'm-3'))
  assert.equal(useLastTap()?.result, 'navigation failed: navigator busy')
})

test('an invalid-id tap is recorded, so the same delivery shows one alert, not two', () => {
  freshProcess()
  stub.state.last = tap('bad id', 'm-4')
  useNotificationDeepLink()
  stub.state.listeners[0](tap('bad id', 'm-4'))
  assert.equal(stub.state.alerts.length, 1)
})
