import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Codex day1 r2 findings 1-3 (kept as regressions). Harness from adversary-push-r10.test.ts.
const stubs = `
export const disk = new Map() // stands in for MMKV's file: outlives a simulated process restart
export const createMMKV = () => ({ getString: (k) => disk.get(k), set: (k, v) => { if (state.failWrites) throw new Error('disk full'); disk.set(k, v) } })
export const state = { listeners: [], navigations: [], alerts: [], last: null }
export const useSyncExternalStore = () => null
export const useRef = (v) => (state.ref ??= { current: v })
export const useEffect = (fn) => { state.cleanup = fn() }
export const useRouter = () => ({ navigate: (a) => { if (state.throwNext) { state.throwNext = false; throw new Error('navigator busy') } state.navigations.push(a.params.id) } })
export const useRootNavigationState = () => (state.notReady ? undefined : { key: 'k' })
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
const circular: any = {}
circular.self = circular
const tap = (identifier: unknown, date: unknown, eventId = 'evt-ok') => ({
  actionIdentifier: 'x',
  notification: { date, request: { content: { data: { eventId } }, identifier } },
})

// Finding 2: malformed metadata must not navigate, even with a valid eventId.
for (const [name, id, date] of [
  ['bigint identifier', 10n, 1],
  ['circular identifier', circular, 2],
  ['object identifier', { a: 1 }, 3],
  ['bigint date', 'tag-a', 10n],
  ['string date', 'tag-b', '1'],
  ['NaN date', 'tag-c', Number.NaN],
] as const) {
  test(`${name} with a valid eventId: no navigation, Event not found`, () => {
    freshProcess()
    stub.state.last = tap(id, date)
    useNotificationDeepLink()
    assert.deepEqual(stub.state.navigations, [])
    assert.equal(stub.state.alerts[0]?.[0], 'Event not found')
  })
}

test('a response whose getter throws: no throw, no navigation, Event not found', () => {
  freshProcess()
  stub.state.last = {
    actionIdentifier: 'x',
    get notification() {
      throw new Error('hostile getter')
    },
  }
  assert.doesNotThrow(() => useNotificationDeepLink())
  assert.deepEqual(stub.state.navigations, [])
  assert.equal(stub.state.alerts[0]?.[0], 'Event not found')
})

test('a proxy that throws on every read: no throw, no navigation, Event not found', () => {
  freshProcess()
  stub.state.last = new Proxy(
    {},
    {
      get() {
        throw new Error('hostile proxy')
      },
    },
  )
  assert.doesNotThrow(() => useNotificationDeepLink())
  assert.deepEqual(stub.state.navigations, [])
  assert.equal(stub.state.alerts[0]?.[0], 'Event not found')
})

// Finding 1: Android restoring the activity re-delivers the launch intent to a new process. A tap
// that was never handled must open then; one that was handled must not open again.
test('a launch tap whose navigation failed opens when Android replays it in a new process, and only then', () => {
  freshProcess()
  const launch = tap('msg-r2-replay', 1765400000000, 'evt-replay')
  stub.state.last = launch
  stub.state.throwNext = true
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, [], 'first attempt failed')

  freshProcess() // process died; Android restores the activity with the same launch intent
  stub.state.last = launch
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, ['evt-replay'], 'the unhandled tap opens on replay')

  freshProcess() // and again later: now it was handled, so the replay does nothing
  stub.state.last = launch
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, [])
})

test('the disk record still knows a tap after 1500 newer taps, in a new process', async () => {
  const writerUrl: string = './handled-taps.ts?r2-writer'
  const readerUrl: string = './handled-taps.ts?r2-reader'
  const first = (await import(writerUrl)) as typeof import('./handled-taps.ts')
  first.markHandled('oldest-launch-tap')
  for (let i = 0; i < 1500; i++) first.markHandled(`later-${i}`)
  const reloaded = (await import(readerUrl)) as typeof import('./handled-taps.ts')
  assert.equal(reloaded.wasHandled('oldest-launch-tap'), true)
})

// Adversary r13 coverage gaps: the readiness gate and clearing the launch response were untested.
test('nothing is handled before the root navigator is ready', () => {
  freshProcess()
  stub.state.notReady = true
  stub.state.last = tap('msg-not-ready', 1765400000001, 'evt-wait')
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, [])
  assert.equal(stub.state.listeners.length, 0)
  stub.state.notReady = false
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, ['evt-wait'])
})

// Changed after adversary r35 (was: "a handled launch response is cleared"): the app no longer clears
// expo's last response, since that slot can hold a newer tap; a handled one seen there again does nothing.
test('a handled launch response left in place does not open again when the effect runs again', () => {
  freshProcess()
  stub.state.last = tap('msg-clear', 1765400000002, 'evt-clear')
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, ['evt-clear'])
  assert.notEqual(stub.state.last, null)
  useNotificationDeepLink()
  assert.deepEqual(stub.state.navigations, ['evt-clear'])
})

test('a long key is stored compactly on disk and still remembered by a new process', async () => {
  const writerUrl: string = './handled-taps.ts?long-writer'
  const readerUrl: string = './handled-taps.ts?long-reader'
  const writer = (await import(writerUrl)) as typeof import('./handled-taps.ts')
  const huge = 'x'.repeat(4000)
  writer.markHandled(huge)
  const reader = (await import(readerUrl)) as typeof import('./handled-taps.ts')
  assert.equal(reader.wasHandled(huge), true)
  assert.equal(reader.wasHandled('x'.repeat(3999)), false)
  const stored: string[] = JSON.parse(stub.disk.get('handled'))
  assert.ok(
    stored.every((k) => k.length <= 300),
    'no stored entry is the full key',
  )
})
