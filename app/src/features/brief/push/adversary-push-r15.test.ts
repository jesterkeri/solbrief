import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary round 15. Spec 4: a malformed response object (wrong field types, throwing getters) never navigates and
// shows "Event not found". Harness from adversary-push-r12.test.ts.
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

const good = { eventId: 'evt-ok', pushId: 'p-r15' }
const base = (extra: Record<string, unknown>) => ({
  notification: { date: 1765000000000, request: { content: { data: good }, identifier: 'm-r15' } },
  ...extra,
})

test('a response whose actionIdentifier is not a string never navigates', () => {
  freshProcess()
  useNotificationDeepLink()
  stub.state.listeners[0](base({ actionIdentifier: 12345 }))
  assert.deepEqual(stub.state.navigations, [], 'navigated on a malformed response')
  assert.equal(stub.state.alerts.length, 1)
})

test('a response whose actionIdentifier getter throws never navigates', () => {
  freshProcess()
  useNotificationDeepLink()
  const hostile = base({})
  Object.defineProperty(hostile, 'actionIdentifier', {
    get: () => {
      throw new Error('boom')
    },
  })
  stub.state.listeners[0](hostile)
  assert.deepEqual(stub.state.navigations, [], 'navigated on a malformed response')
  assert.equal(stub.state.alerts.length, 1)
})

test('a response whose trigger is a throwing getter never navigates', () => {
  freshProcess()
  useNotificationDeepLink()
  const hostile = base({})
  Object.defineProperty(hostile.notification.request, 'trigger', {
    get: () => {
      throw new Error('boom')
    },
  })
  stub.state.listeners[0](hostile)
  assert.deepEqual(stub.state.navigations, [], 'navigated on a malformed response')
})
