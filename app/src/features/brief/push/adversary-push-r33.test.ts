import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r33 (harness from r26): constructed responses, stubbed MMKV and router, expo-notifications and React. Harness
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
export const useRef = (v) => (state.refOverride ?? (state.ref ??= { current: v }))
export const useEffect = (fn) => { state.cleanup = fn() }
export const useRouter = () => ({ navigate: (a) => { if (state.failNav) throw state.navThrow ?? new Error('nav failed'); state.navigations.push(a.params.id) } })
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

const launchTap = (identifier: string, content: unknown, trigger?: unknown) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: {
    date: 1765000000000,
    request: { content, identifier, ...(trigger === undefined ? {} : { trigger }) },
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

let processes = 3000
async function newProcess() {
  stub.state.ref = undefined
  stub.state.refOverride = undefined
  stub.state.listeners.length = 0
  stub.state.navigations.length = 0
  stub.state.alerts.length = 0
  stub.state.last = null
  stub.state.failReads = false
  stub.state.failWrites = false
  stub.state.failNav = false
  const n = ++processes
  const hookUrl: string = `./use-notification-deep-link.ts?p=${n}`
  const lastUrl: string = `./last-tap.ts?p=${n}`
  const mod = (await import(hookUrl)) as typeof import('./use-notification-deep-link.ts')
  const last = (await import(lastUrl)) as typeof import('./last-tap.ts')
  return { hook: mod.useNotificationDeepLink, last }
}

// Contract item 4 (spec): "a navigation that throws shows 'Could not open the event' as in item 3, whatever it throws".
const tapWithNavThrowing = (thrown: unknown, id: string) => {
  stub.state.failNav = true
  stub.state.navThrow = thrown
  const res = launchTap(id, { data: { eventId: 'evt-1', pushId: `p-${id}` } })
  return res
}
const cases: [string, () => unknown][] = [
  ['an Error whose message is a Symbol', () => Object.assign(new Error('x'), { message: Symbol('boom') })],
  [
    'an Error whose message is an object with no prototype',
    () => Object.assign(new Error('x'), { message: Object.create(null) }),
  ],
  [
    'an Error whose message getter returns a Symbol',
    () => Object.defineProperty(new Error('x'), 'message', { get: () => Symbol('boom') }),
  ],
]
for (const [name, make] of cases) {
  test(`R33-1: a navigation that throws ${name} shows "Could not open the event" and does not crash`, async () => {
    stub.disk.clear()
    const { hook } = await newProcess()
    quiet(hook)
    const response = tapWithNavThrowing(make(), 'n-33')
    let crashed: unknown
    try {
      quiet(() => stub.state.listeners[0](response))
    } catch (e) {
      crashed = e
    }
    assert.equal(crashed, undefined, `the handler threw: ${String(crashed)}`)
    assert.equal(stub.state.alerts.at(-1)?.[0], 'Could not open the event')
  })
}
