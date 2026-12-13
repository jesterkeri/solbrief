import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Codex day1 r4 findings 1-4 (kept as regressions; the first two tests are Codex's probes). Harness
// from codex-day1-r3.test.ts: a failing read or write, and a real "new process": importing the hook with ?p=N gives it, and every app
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
export const useRouter = () => ({ navigate: (a) => { state.navigations.push(a.params.id) } })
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

let processes = 0
async function newProcess(): Promise<() => void> {
  stub.state.ref = undefined
  stub.state.listeners.length = 0
  stub.state.navigations.length = 0
  stub.state.alerts.length = 0
  stub.state.last = null
  stub.state.failReads = false
  stub.state.failWrites = false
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
const pressTryAgain = () => {
  const buttons = stub.state.alerts.at(-1)?.[2] as { onPress?: () => void; text: string }[] | undefined
  const retry = buttons?.find((b) => b.text === 'Try again')
  assert.ok(retry?.onPress, 'the alert offers Try again')
  retry.onPress()
}

// Finding 1: with writes failing, a repeat of the same listener delivery after 1998 later taps (one
// short of filling the unsaved set) still acts once. Filling the set is tested separately.
test('review probe: same listener delivery under write failure, after 1998 later unsaved taps, acts once', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.failWrites = true
  quiet(() => {
    const listener = stub.state.listeners[0]
    const first = launchTap('first', { eventId: 'evt', pushId: 'first' })
    listener(first)
    for (let i = 0; i < 1998; i++) listener(launchTap(`m${i}`, { eventId: 'evt', pushId: `p${i}` }))
    listener(first)
    assert.equal(stub.state.navigations.length, 1999)
  })
})

test('once 2000 taps could not be saved, a new tap is held back, never opened twice or silently', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.failWrites = true
  quiet(() => {
    const listener = stub.state.listeners[0]
    for (let i = 0; i < 2000; i++) listener(launchTap(`u${i}`, { eventId: 'evt', pushId: `u${i}` }))
    assert.equal(stub.state.navigations.length, 2000)
    stub.state.alerts.length = 0
    listener(launchTap('new', { eventId: 'evt', pushId: 'new' }))
    assert.equal(stub.state.navigations.length, 2000)
    assert.equal(stub.state.alerts[0]?.[0], 'Could not open the event')
    listener(launchTap('u0', { eventId: 'evt', pushId: 'u0' })) // a repeat is still known
    assert.equal(stub.state.navigations.length, 2000)
  })
})

// Finding 2: a held or failed tap is retried by the user's Try again, not by an effect re-run.
test('a launch tap held back by an unreadable record opens when the user presses Try again', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  const tap = launchTap('held', { eventId: 'evt-h', pushId: 'p-h' })
  stub.state.last = tap
  stub.state.failReads = true
  hook()
  assert.deepEqual(stub.state.navigations, [])
  pressTryAgain() // still unreadable: held again, nothing opens
  assert.deepEqual(stub.state.navigations, [])
  stub.state.failReads = false
  pressTryAgain()
  assert.deepEqual(stub.state.navigations, ['evt-h'])
  // Changed after adversary r35 (was: the launch response is cleared once opened): it stays, and the
  // effect running again does not reopen it.
  hook()
  assert.deepEqual(stub.state.navigations, ['evt-h'])
  pressTryAgain() // an old alert pressed again does not open it twice
  assert.deepEqual(stub.state.navigations, ['evt-h'])
})

test('a listener tap held back by an unreadable record is not lost: Try again opens it', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.failReads = true
  stub.state.listeners[0](launchTap('live', { eventId: 'evt-l', pushId: 'p-l' }))
  stub.state.failReads = false
  pressTryAgain()
  assert.deepEqual(stub.state.navigations, ['evt-l'])
})

test('Try again after the hook is gone does nothing', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  stub.state.last = launchTap('gone', { eventId: 'evt-g', pushId: 'p-g' })
  stub.state.failReads = true
  hook()
  stub.state.failReads = false
  stub.state.cleanup() // the effect is torn down
  pressTryAgain()
  assert.deepEqual(stub.state.navigations, [])
})

// Finding 3: a data container of the wrong type is a malformed response, even with a valid field elsewhere.
test('review probe: malformed data container with remote event must not navigate', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  const tap: any = launchTap('bad-container', { eventId: 'evt', pushId: 'p' })
  tap.notification.request.content.data = 42
  tap.notification.request.trigger = { remoteMessage: { data: { eventId: 'evt', pushId: 'p' } } }
  stub.state.listeners[0](tap)
  assert.deepEqual(stub.state.navigations, [])
  assert.equal(stub.state.alerts[0]?.[0], 'Event not found')
})

const valid = { eventId: 'evt', pushId: 'p' }
for (const [name, mutate] of [
  ['content.data an array', (r: any) => (r.notification.request.content.data = [valid])],
  ['content.data a string', (r: any) => (r.notification.request.content.data = JSON.stringify(valid))],
  ['trigger a number', (r: any) => (r.notification.request.trigger = 5)],
  ['remoteMessage a string', (r: any) => (r.notification.request.trigger = { remoteMessage: 'x' })],
  ['remoteMessage.data an array', (r: any) => (r.notification.request.trigger = { remoteMessage: { data: [] } })],
  [
    'a body that is not JSON',
    (r: any) => (r.notification.request.trigger = { remoteMessage: { data: { body: 'x' } } }),
  ],
  [
    'a body that is JSON but not an object',
    (r: any) => (r.notification.request.trigger = { remoteMessage: { data: { body: '[1]' } } }),
  ],
  [
    'a body that is not a string',
    (r: any) => (r.notification.request.trigger = { remoteMessage: { data: { body: 5 } } }),
  ],
] as const) {
  test(`${name}, with a valid eventId in content.data: no navigation, Event not found`, async () => {
    stub.disk.clear()
    const hook = await newProcess()
    hook()
    const tap: any = launchTap(`c-${name}`, valid)
    mutate(tap)
    if (
      Array.isArray(tap.notification.request.content.data) ||
      typeof tap.notification.request.content.data !== 'object'
    ) {
      tap.notification.request.trigger ??= { remoteMessage: { data: valid } }
    }
    stub.state.listeners[0](tap)
    assert.deepEqual(stub.state.navigations, [])
    assert.equal(stub.state.alerts[0]?.[0], 'Event not found')
  })
}

for (const [name, mutate] of [
  [
    'content.data null, the Firebase copy valid',
    (r: any) => {
      r.notification.request.content.data = null
      r.notification.request.trigger = { remoteMessage: { data: { ...valid, body: JSON.stringify(valid) } } }
    },
  ],
  ['trigger null', (r: any) => (r.notification.request.trigger = null)],
  [
    'remoteMessage.data without a body',
    (r: any) => (r.notification.request.trigger = { remoteMessage: { data: valid } }),
  ],
] as const) {
  test(`absent shapes still open: ${name}`, async () => {
    stub.disk.clear()
    const hook = await newProcess()
    hook()
    const tap: any = launchTap(`a-${name}`, valid)
    mutate(tap)
    stub.state.listeners[0](tap)
    assert.deepEqual(stub.state.navigations, ['evt'])
  })
}

// Finding 4: an unreadable response reports what it could not read as unknown, not as absent.
test('an unreadable response shows unknown, not none, in the diagnostic', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  const tap: any = launchTap('throws', valid)
  Object.defineProperty(tap, 'actionIdentifier', {
    get() {
      throw new Error('hostile getter')
    },
  })
  stub.state.listeners[0](tap)
  const lastTapUrl: string = `./last-tap.ts?p=${processes}`
  const shown = ((await import(lastTapUrl)) as typeof import('./last-tap.ts')).useLastTap()
  assert.equal(shown?.result, 'unreadable response')
  assert.equal(shown?.eventId, 'unknown (response unreadable)')
  assert.equal(shown?.source, 'unknown')
  assert.equal(shown?.action, 'unknown')
  assert.deepEqual(shown?.contentKeys, ['unknown'])
})
