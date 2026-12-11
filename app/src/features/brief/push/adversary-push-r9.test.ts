import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary round 9 (kept as regression): a launch tap whose navigation failed must still be there
// for the next attempt. Harness from push-tap-identity.test.ts, except clearLastNotificationResponseAsync
// really clears the launch response, as the native one does.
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

// Adversary round 9. Spec rule 3: "a failed navigation can be retried". The cold-start tap is only
// available through getLastNotificationResponse; the handler clears it even when navigation failed,
// so the next effect run (router identity or readiness change) can never retry it.
test('a launch tap whose navigation failed is retried when the effect runs again', () => {
  freshProcess()
  stub.state.throwNext = true
  stub.state.last = tap('evt-r9', 'p-r9')
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, [])
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, ['evt-r9'])
})
