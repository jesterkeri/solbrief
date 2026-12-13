import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Codex day1 r9 F1 (harness copied from codex-day1-r8; was r35 (R35-1: a hook whose setup throws leaves its opener behind; R35-2: handling one tap clears the pending last response of another) (harness copied from codex-day1-r7.test.ts). Was: Codex day1 r7 findings 1-3 (harness copied from codex-day1-r6.test.ts). Was: Codex day1 r6 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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
export const addNotificationResponseReceivedListener = (l) => { if (state.addThrow) throw state.addThrow; state.listeners.push(l); return { remove() { if (state.removeThrow) throw state.removeThrow } } }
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
  stub.state.addThrow = undefined
  stub.state.removeThrow = undefined
  const url: string = `./use-notification-deep-link.ts?p=${++processes}`
  const mod = (await import(url)) as typeof import('./use-notification-deep-link.ts')
  return mod.useNotificationDeepLink
}

const quiet = <T>(fn: () => T): T => {
  const warn = console.warn
  console.warn = () => {}
  try {
    return fn()
  } finally {
    console.warn = warn
  }
}
void quiet

// Adversary r42. Spec 8 and the stated rule: "the diagnostic's data key lists show exactly the source data
// object's own enumerable keys". A data object that is a Proxy lists its keys in the order its ownKeys trap
// gives (Object.keys does not sort a Proxy's keys). The snapshot copies the names into a plain object, which
// puts integer-like names first, so the diagnostic lists the keys in another order than the source. With
// more than 20 keys that also changes which ones are shown before "(+N more)".
test("R42-1: the diagnostic lists the data keys in the source object's own order", async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const lt: any = await import(`./last-tap.ts?p=${processes}`)
  const names = [...Array.from({ length: 22 }, (_, i) => `k${i}`), '7']
  const target: Record<string, number> = {}
  for (const n of names) target[n] = 1
  const data = new Proxy(target, { ownKeys: () => names })
  const sourceKeys = Object.keys(data)
  assert.deepEqual(sourceKeys, names)
  const response = {
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: { date: 1700000000000, request: { identifier: 'order-1', content: { data } } },
  }
  quiet(() => stub.state.listeners[0](response))
  const shown: string[] = lt.useLastTap().contentKeys
  assert.deepEqual(shown, [...sourceKeys.slice(0, 20).map((k) => JSON.stringify(k)), '(+3 more)'])
})
