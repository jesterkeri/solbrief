import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r41 (harness copied from codex-day1-r9.test.ts).
// Spec 4: "A throwing expo-notifications call never crashes the app." Spec 3(b): reading or writing the
// record can fail. push-notifications.ts calls Notifications.setNotificationHandler at import time, and
// handled-taps.ts calls createMMKV at import time, both outside any try. The root layout imports both, so
// a throw in either one fails the layout module and the app never starts.
const stubs = `
export const disk = new Map()
export const state = { listeners: [], navigations: [], alerts: [], last: null, handlerThrows: false, mmkvThrows: false }
export const createMMKV = () => {
  if (state.mmkvThrows) throw new Error('MMKV unavailable')
  return {
    getString: (k) => disk.get(k),
    set: (k, v) => { disk.set(k, v) },
  }
}
export const setNotificationHandler = () => { if (state.handlerThrows) throw new Error('native handler module unavailable') }
export const AndroidImportance = { HIGH: 4 }
export const Platform = { OS: 'android' }
export const isDevice = true
export default { expoConfig: {} }
export const useSyncExternalStore = (sub, get) => get()
export const useEffect = (fn) => { state.cleanup = fn() }
export const useRouter = () => ({ navigate: (a) => { state.navigations.push(a.params.id) } })
export const useRootNavigationState = () => ({ key: 'k' })
export const getLastNotificationResponse = () => state.last
export const addNotificationResponseReceivedListener = (l) => { state.listeners.push(l); return { remove() {} } }
export const Alert = { alert: (...a) => state.alerts.push(a) }
`
const hooks = `
const all = ['react', 'expo-notifications', 'expo-router', 'react-native', 'react-native-mmkv', 'expo-constants', 'expo-device']
export async function resolve(spec, ctx, next) {
  if (all.includes(spec)) return { url: 'stub:all', shortCircuit: true }
  if (spec.startsWith('@/')) {
    const proc = ctx.parentURL ? new URL(ctx.parentURL).search : ''
    return next(new URL('../../../' + spec.slice(2) + '.ts' + proc, ${JSON.stringify(import.meta.url)}).href, ctx)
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

let processes = 5000

test('R41-1: a throwing Notifications.setNotificationHandler does not stop the app from loading', async () => {
  stub.state.handlerThrows = true
  stub.state.mmkvThrows = false
  try {
    const url: string = `./push-notifications.ts?p=${++processes}`
    await assert.doesNotReject(import(url))
  } finally {
    stub.state.handlerThrows = false
  }
})

test('R41-2: a failing createMMKV does not stop the app from loading, and a tap is held back or opened', async () => {
  stub.state.mmkvThrows = true
  stub.state.handlerThrows = false
  try {
    const url: string = `./use-notification-deep-link.ts?p=${++processes}`
    await assert.doesNotReject(import(url))
    // Changed after adversary r43 (the body only imported the module): a tap is delivered too. Storage
    // that cannot be created counts as an unreadable record, so the tap is held back with that reason.
    const mod = await import(url)
    stub.state.listeners.length = 0
    stub.state.navigations.length = 0
    stub.state.alerts.length = 0
    mod.useNotificationDeepLink()
    const tap = {
      actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
      notification: {
        date: 1,
        request: { identifier: 'r41-2', content: { data: { eventId: 'evt-1', pushId: 'p1' } } },
      },
    }
    stub.state.listeners[0](tap)
    assert.deepEqual(stub.state.navigations, [])
    assert.equal(stub.state.alerts.length, 1)
    assert.equal(stub.state.alerts[0][0], 'Could not open the event')
    assert.match(stub.state.alerts[0][1], /could not check whether this notification was already opened/)
  } finally {
    stub.state.mmkvThrows = false
  }
})
