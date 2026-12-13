import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r45 (harness copied from adversary-push-r35.test.ts). Harness
// from codex-day1-r4.test.ts: a failing read or write, and a real "new process": importing the hook with ?p=N gives it, and every app
// module it imports, fresh module state (the disk map is shared, as MMKV's file would be).
const stubs = `
export const disk = new Map()
export const createMMKV = () => ({
  getString: (k) => { if (state.failReads) throw new Error('read failed'); return disk.get(k) },
  set: (k, v) => { if (state.failWrites) throw new Error('disk full'); disk.set(k, v) },
})
export const state = { listeners: [], navigations: [], alerts: [], last: null }
export const useSyncExternalStore = (sub, get) => get()
export const useRef = (v) => (state.ref ??= { current: v })
export const useEffect = (fn) => { state.cleanup = fn() }
export const useRouter = () => ({ navigate: (a) => { if (state.navThrow !== undefined) throw state.navThrow; state.navigations.push(a.params.id) } })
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

let processes = 1000
async function newProcess(): Promise<() => void> {
  stub.state.ref = undefined
  stub.state.listeners.length = 0
  stub.state.navigations.length = 0
  stub.state.alerts.length = 0
  stub.state.last = null
  stub.state.failReads = false
  stub.state.failWrites = false
  stub.state.navThrow = undefined
  const url: string = `./use-notification-deep-link.ts?p=${++processes}`
  const mod = (await import(url)) as typeof import('./use-notification-deep-link.ts')
  return mod.useNotificationDeepLink
}
const launchTap = (identifier: string, data: Record<string, unknown>, remote?: Record<string, unknown>) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: {
    date: 1765000000000,
    request: {
      content: { data },
      identifier,
      ...(remote ? { trigger: { remoteMessage: { data: remote }, type: 'push' } } : {}),
    },
  },
})

const quiet = <T>(fn: () => T): T => {
  const warn = console.warn
  console.warn = () => {}
  try {
    return fn()
  } finally {
    console.warn = warn
  }
}

// Spec 3 limit (c): "an old tap may act again once 2,000 or more newer distinct taps were saved after it".
// A readable bad tap with a string identifier is saved under two keys (its error key and its identity key) in
// the same 2,000-key record the opened taps live in, so 1,000 newer bad taps push an opened tap out of the
// record, and Android's replay of its launch intent in a new process opens its card a second time.
test('R45-1: an opened tap is still remembered after 1,000 newer distinct bad taps were saved', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const listener = stub.state.listeners[0]
  const opened = launchTap('n-open', { eventId: 'evt-open', pushId: 'p-open' })
  quiet(() => listener(opened))
  assert.deepEqual(stub.state.navigations, ['evt-open'])
  for (let i = 0; i < 1000; i++) {
    quiet(() => listener(launchTap(`bad-${i}`, { pushId: `p${i}` })))
  }
  const hook2 = await newProcess()
  stub.state.last = opened // Android replays the old launch intent in the new process
  quiet(hook2)
  assert.deepEqual(stub.state.navigations, [], 'an already opened tap opened again after only 1,000 newer taps')
})
