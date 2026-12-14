import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Codex day1 r1 findings 1 (tap identity) and 3 (record only after handling). Same harness as
// adversary-push-r3.test.ts, with a navigate that can be told to throw once.
const stubs = `
const disk = new Map() // stands in for MMKV's file: outlives a simulated process restart
export const createMMKV = () => ({ getString: (k) => disk.get(k), set: (k, v) => { if (state.failWrites) throw new Error('disk full'); disk.set(k, v) } })
export const state = { listeners: [], navigations: [], alerts: [], last: null }
export const useSyncExternalStore = () => null
export const useRef = (v) => (state.ref ??= { current: v })
export const useEffect = (fn) => { state.cleanup = fn() }
export const useRouter = () => ({ navigate: (a) => { if (state.throwNext) { state.throwNext = false; throw new Error('navigator busy') } state.navigations.push(a.params.id) } })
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

const tap = (eventId: string, pushId?: string) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: {
    date: 1765000000000,
    request: { content: { data: pushId === undefined ? { eventId } : { eventId, pushId } }, identifier: 'tag-1' },
  },
})

function freshProcess() {
  stub.state.ref = undefined
  stub.state.listeners.length = 0
  stub.state.navigations.length = 0
  stub.state.alerts.length = 0
  stub.state.last = null
}

test('two pushes with the same tag, send time and event but different pushIds each open the card', () => {
  freshProcess()
  useNotificationDeepLink()
  const [listener] = stub.state.listeners
  listener(tap('evt-a', 'p-1'))
  listener(tap('evt-a', 'p-2'))
  assert.deepEqual(stub.state.navigations, ['evt-a', 'evt-a'])
})

test('the same delivery seen twice (launch response and listener) still acts once', () => {
  freshProcess()
  stub.state.last = tap('evt-b', 'p-3')
  useNotificationDeepLink()
  stub.state.listeners[0](tap('evt-b', 'p-3'))
  assert.deepEqual(stub.state.navigations, ['evt-b'])
})

test('a navigation that throws is not recorded, so the second delivery of the same tap opens the card', () => {
  freshProcess()
  stub.state.throwNext = true
  stub.state.last = tap('evt-c', 'p-4')
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, [])
  assert.equal(stub.state.alerts.length, 1)
  stub.state.listeners[0](tap('evt-c', 'p-4'))
  assert.deepEqual(stub.state.navigations, ['evt-c'])
})

test('a storage failure after the card opened does not report a failed open', () => {
  freshProcess()
  stub.state.failWrites = true
  const warn = console.warn
  console.warn = () => {}
  try {
    stub.state.last = tap('evt-d', 'p-5')
    useNotificationDeepLink()
  } finally {
    console.warn = warn
    stub.state.failWrites = false
  }
  assert.deepEqual(stub.state.navigations, ['evt-d'])
  assert.equal(stub.state.alerts.length, 0)
})
