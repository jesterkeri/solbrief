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

const tap = (eventId: unknown, identifier: string, pushId?: string, date = 1765000000000) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { date, request: { content: { data: { eventId, pushId } }, identifier } },
})

function freshProcess() {
  stub.state.ref = undefined
  stub.state.listeners.length = 0
  stub.state.navigations.length = 0
  stub.state.alerts.length = 0
  stub.state.last = null
}

// Adversary round 14. Spec 2: Android replaying an old, already handled launch intent in a new process must never
// reopen that card. A real FCM data message can carry a pushId of well over 1000 characters (limit is 4 KB).
test('a handled tap with a long pushId is not reopened when Android replays its launch intent in a new process', async () => {
  freshProcess()
  useNotificationDeepLink()
  const longPushId = 'p'.repeat(1500)
  const delivered = tap('evt-long', 'msg-long', longPushId)
  stub.state.listeners[0](delivered)
  assert.deepEqual(stub.state.navigations, ['evt-long'])
  // New process: empty in-memory state, same disk. The replay is the same delivery.
  const reloadedUrl: string = './handled-taps.ts?new-process-r14'
  const reloaded = (await import(reloadedUrl)) as typeof import('./handled-taps.ts')
  const key = JSON.stringify(['msg-long', 1765000000000, 'evt-long', longPushId])
  assert.equal(reloaded.wasHandled(key), true, 'the replayed launch tap would open the card a second time')
})
