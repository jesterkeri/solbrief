import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Codex day1 r6 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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

test('F1: a getter that changes its answer cannot pass validation and still navigate', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  let reads = 0
  const tap = launchTap('m1', { eventId: 'evt', pushId: 'p1' }) as Record<string, unknown>
  Object.defineProperty(tap, 'actionIdentifier', { enumerable: true, get: () => (reads++ === 0 ? 'default' : 42) })
  stub.state.last = tap
  quiet(hook)
  // Read once: the action is 'default' everywhere, so the tap opens, and the diagnostic agrees.
  assert.equal(reads, 1, 'the response was read more than once')
  assert.deepEqual(stub.state.navigations, ['evt'])
  assert.equal((await lastTap())?.action, '"default"')
})
test('F1: a getter that answers 42 first never navigates, and the diagnostic shows what was read', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  let reads = 0
  const tap = launchTap('m1', { eventId: 'evt', pushId: 'p1' }) as Record<string, unknown>
  Object.defineProperty(tap, 'actionIdentifier', { enumerable: true, get: () => (reads++ === 0 ? 42 : 'default') })
  stub.state.last = tap
  quiet(hook)
  assert.deepEqual(stub.state.navigations, [])
  const shown = await lastTap()
  assert.equal(shown?.result, 'malformed response')
  assert.equal(shown?.action, 'malformed (number, not text)')
})
test('F2: a readable eventId does not hide an unreadable place that could hold another', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  stub.state.last = {
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: {
      date: 1765000000000,
      request: {
        content: { data: 42 },
        identifier: 'm1',
        trigger: { remoteMessage: { data: { eventId: 'evt-remote', pushId: 'p' } }, type: 'push' },
      },
    },
  }
  quiet(hook)
  assert.deepEqual(stub.state.navigations, [])
  const shown = await lastTap()
  assert.equal(shown?.result, 'malformed response')
  assert.equal(shown?.eventId, 'unknown (response unreadable)')
})
test('F3: a falsy launch response other than null or undefined is handled as malformed', async () => {
  for (const last of [false, 0, '']) {
    stub.disk.clear()
    const hook = await newProcess()
    stub.state.last = last
    quiet(hook)
    assert.deepEqual(stub.state.navigations, [])
    assert.equal(stub.state.alerts[0]?.[0], 'Event not found', `launch value ${JSON.stringify(last)} was ignored`)
  }
})
test('F3: no launch tap (null or undefined) shows nothing', async () => {
  for (const last of [null, undefined]) {
    stub.disk.clear()
    const hook = await newProcess()
    stub.state.last = last
    quiet(hook)
    assert.deepEqual(stub.state.alerts, [])
    assert.deepEqual(stub.state.navigations, [])
  }
})
test("Expo's real content shape (a hidden dataString getter) still opens, and that getter is never read", async () => {
  stub.disk.clear()
  const hook = await newProcess()
  const tap = launchTap('m1', { eventId: 'evt', pushId: 'p1' }) as any
  let dataStringReads = 0
  // As expo-notifications' mapNotificationContent builds it: data parsed, dataString a non-enumerable getter.
  Object.defineProperty(tap.notification.request.content, 'dataString', {
    get: () => {
      dataStringReads++
      return '{"eventId":"evt","pushId":"p1"}'
    },
  })
  stub.state.last = tap
  quiet(hook)
  assert.deepEqual(stub.state.navigations, ['evt'])
  assert.equal(dataStringReads, 0)
})
test('follow-up (adversary r32 suspicion): a navigation error that cannot become text still shows the alert', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  stub.state.navThrow = Object.create(null) // no toString: String() of it throws
  stub.state.last = launchTap('m1', { eventId: 'evt', pushId: 'p1' })
  assert.doesNotThrow(() => quiet(hook))
  assert.deepEqual(stub.state.navigations, [])
  assert.equal(stub.state.alerts[0]?.[0], 'Could not open the event')
  assert.equal(stub.state.alerts[0]?.[1], 'unknown error')
})
