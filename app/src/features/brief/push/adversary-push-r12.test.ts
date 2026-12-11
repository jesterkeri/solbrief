import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary round 12. Coverage gaps found by mutation: each test below passes on the current code and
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

function freshProcess() {
  stub.state.ref = undefined
  stub.state.listeners.length = 0
  stub.state.navigations.length = 0
  stub.state.alerts.length = 0
  stub.state.last = null
}

test('two different malformed responses each show "Event not found" (spec 4)', () => {
  freshProcess()
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  listener({ notification: { date: 1, request: { identifier: 5 } } })
  listener({ notification: { date: 2, request: { identifier: 6 } } })
  assert.equal(stub.state.alerts.length, 2)
})

test('two different responses with no eventId (distinct message ids) each show "Event not found"', () => {
  freshProcess()
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  listener({ notification: { date: 1, request: { content: { data: {} }, identifier: 'm1' } } })
  listener({ notification: { date: 2, request: { content: { data: {} }, identifier: 'm2' } } })
  assert.equal(stub.state.alerts.length, 2)
})

test('two malformed responses that differ only in a non-string identifier each show "Event not found"', () => {
  freshProcess()
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  listener({ notification: { date: 777, request: { identifier: 5 } } })
  listener({ notification: { date: 777, request: { identifier: 6 } } })
  assert.equal(stub.state.alerts.length, 2)
})

test('a second non-object response (null) also shows "Event not found"', () => {
  freshProcess()
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  listener(null)
  listener(null)
  assert.equal(stub.state.alerts.length, 2)
})
