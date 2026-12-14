import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary round 17. Spec 4: wrong field types never navigate. Harness from adversary-push-r12.test.ts.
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

const resp = (content: unknown, remote: unknown) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: {
    date: 1765000000001,
    request: { content: { data: content }, identifier: 'm-r17', trigger: { remoteMessage: { data: remote } } },
  },
})

test('two valid but different eventIds in content.data and remoteMessage.data never navigate (spec 4)', () => {
  freshProcess()
  useNotificationDeepLink()
  stub.state.listeners[0](resp({ eventId: 'card-A', pushId: 'p1' }, { eventId: 'card-B' }))
  assert.deepEqual(stub.state.navigations, [], 'disagreeing data opened a card')
})

test('content.data eventId differing from the Expo body JSON eventId never navigates (spec 4)', () => {
  freshProcess()
  useNotificationDeepLink()
  stub.state.listeners[0](resp({ eventId: 'card-A' }, { body: JSON.stringify({ eventId: 'card-B' }) }))
  assert.deepEqual(stub.state.navigations, [], 'disagreeing data opened a card')
})
