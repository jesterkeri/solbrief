import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

// Codex day1 r3 findings 1-3 (kept as regressions). Harness from codex-day1-r2.test.ts, plus a
// failing read, and a real "new process": importing the hook with ?p=N gives it, and every app
// module it imports, fresh module state (the disk map is shared, as MMKV's file would be).
const stubs = `
export const disk = new Map()
export const createMMKV = () => ({
  getString: (k) => { if (state.failReads) throw new Error('read failed'); return disk.get(k) },
  set: (k, v) => { if (state.failWrites) throw new Error('disk full'); disk.set(k, v) },
})
export const state = { listeners: [], navigations: [], alerts: [], last: null }
export const useSyncExternalStore = () => null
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

// Finding 1: a failed lookup must not reopen a launch tap an earlier process already opened.
test('a handled launch tap replayed in a new process while the record cannot be read does not open', async () => {
  stub.disk.clear()
  let hook = await newProcess()
  const tap = launchTap('msg-1', { eventId: 'evt-a', pushId: 'p-1' })
  stub.state.last = tap
  hook()
  assert.deepEqual(stub.state.navigations, ['evt-a'])

  hook = await newProcess() // process died; Android restores the activity with the same launch intent
  stub.state.last = tap
  stub.state.failReads = true
  hook()
  assert.deepEqual(stub.state.navigations, [])
  assert.equal(stub.state.alerts[0]?.[0], 'Could not open the event')
  assert.equal(stub.state.last, tap, 'the launch response is kept for a later attempt')

  stub.state.failReads = false // the record is readable again: it was handled, so still nothing opens
  hook()
  assert.deepEqual(stub.state.navigations, [])
})

test('a fresh launch tap held back by an unreadable record opens once the record can be read', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  stub.state.last = launchTap('msg-2', { eventId: 'evt-b', pushId: 'p-2' })
  stub.state.failReads = true
  hook()
  assert.deepEqual(stub.state.navigations, [])
  stub.state.failReads = false
  hook() // the effect runs again
  assert.deepEqual(stub.state.navigations, ['evt-b'])
  hook() // changed after adversary r35 (was: the response is cleared): left in place, it does not reopen
  assert.deepEqual(stub.state.navigations, ['evt-b'])
})

test('a tap found on disk is still known in that process after the record becomes unreadable', async () => {
  stub.disk.clear()
  let hook = await newProcess()
  const tap = launchTap('msg-3', { eventId: 'evt-c', pushId: 'p-3' })
  stub.state.last = tap
  hook()
  hook = await newProcess()
  stub.state.last = tap
  hook() // replay found on disk: nothing opens
  stub.state.failReads = true
  stub.state.listeners[0](tap) // the same intent again (activity re-created in this process)
  assert.deepEqual(stub.state.navigations, [])
  assert.deepEqual(stub.state.alerts, [])
})

// Finding 2: invalid or conflicting push fields must not navigate. The first two are Codex's probes.
for (const [name, data, remote] of [
  ['a numeric pushId', { eventId: 'valid', pushId: 123 }, undefined],
  ['a null eventId contradicting the Firebase copy', { eventId: null }, { eventId: 'valid' }],
  ['a null pushId', { eventId: 'valid', pushId: null }, undefined],
  ['an empty pushId', { eventId: 'valid', pushId: '' }, undefined],
  ['pushIds that disagree', { eventId: 'valid', pushId: 'p-a' }, { eventId: 'valid', pushId: 'p-b' }],
  ['a pushId only in the Firebase copy, of the wrong type', { eventId: 'valid' }, { eventId: 'valid', pushId: 5 }],
] as const) {
  test(`${name}: no navigation, Event not found`, async () => {
    stub.disk.clear()
    const hook = await newProcess()
    hook()
    stub.state.listeners[0](launchTap(`id-${name}`, data, remote))
    assert.deepEqual(stub.state.navigations, [])
    assert.equal(stub.state.alerts[0]?.[0], 'Event not found')
  })
}

test('a push without a pushId (sent by hand) still opens', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.listeners[0](launchTap('hand-1', { eventId: 'valid' }, { eventId: 'valid' }))
  assert.deepEqual(stub.state.navigations, ['valid'])
})

test('a bad pushId tap never blocks a good tap with the same identifier, date and eventId', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.listeners[0](launchTap('same', { eventId: 'valid', pushId: 7 }))
  stub.state.listeners[0](launchTap('same', { eventId: 'valid' }))
  assert.deepEqual(stub.state.navigations, ['valid'])
})

// Finding 3: many distinct long hostile keys must not grow this process's memory without bound.
test('the in-memory record is bounded in count and in size', async () => {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  const url: string = `./handled-taps.ts?p=mem`
  const taps = (await import(url)) as typeof import('./handled-taps.ts')
  stub.disk.clear()
  stub.state.failReads = true // memory is all the process has
  // Each key is a fresh 100 KB string, as JSON.stringify builds it in the handler.
  const long = (i: number) => JSON.stringify([i, 'x'.repeat(100_000)])
  gc()
  const before = process.memoryUsage().heapUsed
  for (let i = 0; i < 2001; i++) {
    taps.markHandled(long(i))
  }
  gc()
  const grown = process.memoryUsage().heapUsed - before
  // Holding every key whole would be about 200 MB; compact keys are about 2000 x 230 chars.
  assert.ok(grown < 20 * 1024 * 1024, `heap grew ${Math.round(grown / 1024 / 1024)} MB`)
  // Codex day1 r4 F1: unsaved taps are never dropped (nothing else remembers them); once 2000 pile
  // up, a new tap gets "cannot tell" instead of a false "not handled". Since Codex day1 r5 F3 that
  // answer says why ('unreadable' or 'full'), not the old null shared by both.
  assert.equal(taps.wasHandled(long(0)), true, 'the oldest unsaved tap is still remembered')
  assert.equal(taps.wasHandled(long(1999)), true)
  // Reads fail in this test, so the reason given is the failed read; 'full' with a readable record is
  // tested in codex-day1-r5.test.ts.
  assert.equal(taps.wasHandled(long(2000)), 'unreadable', 'past the bound, a new tap cannot be tracked')
  stub.state.failReads = false
})
