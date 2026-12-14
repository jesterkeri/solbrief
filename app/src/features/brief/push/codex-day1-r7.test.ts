import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

// Codex day1 r7 findings 1-3 (harness copied from codex-day1-r6.test.ts). Was: Codex day1 r6 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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
const lastTap = async () => {
  const url: string = `./last-tap.ts?p=${processes}`
  return ((await import(url)) as typeof import('./last-tap.ts')).useLastTap()
}

test('F1: one data object at two places is read once, and the tap opens what that one read saw', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  let reads = 0
  const shared: Record<string, unknown> = { pushId: 'p1' }
  Object.defineProperty(shared, 'eventId', { enumerable: true, get: () => (reads++ === 0 ? 'evt-a' : 'evt-b') })
  stub.state.last = launchTap('m1', shared, shared)
  quiet(hook)
  assert.equal(reads, 1, `eventId was read ${reads} times`)
  assert.deepEqual(stub.state.navigations, ['evt-a'])
  assert.deepEqual(stub.state.alerts, [])
})

test('F2: an unrelated data key is listed but its value is never read, even a throwing getter', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  let touched = 0
  const data: Record<string, unknown> = { eventId: 'evt', pushId: 'p1' }
  Object.defineProperty(data, 'extra', {
    enumerable: true,
    get: () => {
      touched++
      throw new Error('not for you')
    },
  })
  stub.state.last = launchTap('m1', data)
  quiet(hook)
  assert.equal(touched, 0, 'an unrelated value was read')
  assert.deepEqual(stub.state.navigations, ['evt'])
  const shown = (await lastTap()) as { contentKeys: string[]; result: string }
  assert.deepEqual(shown.contentKeys, ['"eventId"', '"pushId"', '"extra"'])
  assert.equal(shown.result, 'opened event card')
})

test('F3: a Try again alert does not keep an unused payload alive', async () => {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  stub.disk.clear()
  const hook = await newProcess()
  stub.state.navThrow = new Error('navigator busy')
  let payload: object | undefined = { big: 'x'.repeat(1_000_000) }
  const ref = new WeakRef(payload)
  stub.state.last = launchTap('m1', { eventId: 'evt', pushId: 'p1', extra: payload })
  payload = undefined
  quiet(hook)
  stub.state.last = null // the stub's own copy of the launch response
  assert.equal(stub.state.alerts.length, 1, 'expected the Could not open alert')
  await new Promise((r) => setTimeout(r, 0))
  gc()
  assert.equal(ref.deref(), undefined, 'the unused payload is still reachable while the alert is up')
  // Try again still acts on the first observation.
  stub.state.navThrow = undefined
  stub.state.alerts[0][2][1].onPress()
  assert.deepEqual(stub.state.navigations, ['evt'])
})

test('follow-up (adversary r34 suspicion): content.data.body is not used, so its value is never read', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  let touched = 0
  const data: Record<string, unknown> = { eventId: 'evt', pushId: 'p1' }
  Object.defineProperty(data, 'body', {
    enumerable: true,
    get: () => {
      touched++
      throw new Error('not for you')
    },
  })
  stub.state.last = launchTap('m1', data)
  quiet(hook)
  assert.equal(touched, 0, 'content.data.body was read')
  assert.deepEqual(stub.state.navigations, ['evt'])
})
