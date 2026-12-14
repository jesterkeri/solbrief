import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Codex day1 r5 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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

let processes = 1000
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
const lastTap = async () => {
  const url: string = `./last-tap.ts?p=${processes}`
  return ((await import(url)) as typeof import('./last-tap.ts')).useLastTap()
}

test('F1: a non-object content envelope does not navigate, even with a valid eventId elsewhere', async () => {
  for (const content of [42, 'x', true, ['a']]) {
    stub.disk.clear()
    const hook = await newProcess()
    stub.state.last = {
      actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
      notification: {
        date: 1765000000000,
        request: {
          content,
          identifier: 'm1',
          trigger: { remoteMessage: { data: { eventId: 'evt', pushId: 'p1' } }, type: 'push' },
        },
      },
    }
    quiet(hook)
    assert.deepEqual(stub.state.navigations, [], `content ${JSON.stringify(content)} navigated`)
    assert.equal((await lastTap())?.result, 'malformed response')
  }
})
test('F1: a non-object request or notification envelope does not navigate', async () => {
  for (const last of [{ notification: 7 }, { notification: { date: 1765000000000, request: 'r' } }]) {
    stub.disk.clear()
    const hook = await newProcess()
    stub.state.last = { actionIdentifier: 'expo.modules.notifications.actions.DEFAULT', ...last }
    quiet(hook)
    assert.deepEqual(stub.state.navigations, [])
  }
})
test('F1: absent or null containers still open (the shapes native code produces)', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  stub.state.last = launchTap('m-ok', { eventId: 'evt', pushId: 'p-ok' })
  stub.state.last.notification.request.trigger = null
  quiet(hook)
  assert.deepEqual(stub.state.navigations, ['evt'])
})

// F2: the stated limit is "2,000 or more newer saves" (the record holds the newest 2,000, the tap
// itself included). Each count is checked in a fresh process reading the same disk.
for (const [newer, kept] of [
  [1999, true],
  [2000, false],
  [2001, false],
] as const) {
  test(`F2: after ${newer} newer saves, a fresh process ${kept ? 'still knows' : 'no longer knows'} the old tap`, async () => {
    stub.disk.clear()
    stub.state.failReads = false
    stub.state.failWrites = false
    const writerUrl: string = `./handled-taps.ts?r5-writer-${newer}`
    const readerUrl: string = `./handled-taps.ts?r5-reader-${newer}`
    const writer = (await import(writerUrl)) as typeof import('./handled-taps.ts')
    writer.markHandled('old-launch-tap')
    for (let i = 0; i < newer; i++) writer.markHandled(`newer-${i}`)
    const reader = (await import(readerUrl)) as typeof import('./handled-taps.ts')
    assert.equal(reader.wasHandled('old-launch-tap'), kept)
  })
}

test('F3: a full unsaved set with readable storage says so, asks for a restart, and never claims a failed read', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.failWrites = true
  const listener = stub.state.listeners[0]
  quiet(() => {
    for (let i = 0; i < 2000; i++) listener(launchTap(`u${i}`, { eventId: 'evt', pushId: `u${i}` }))
  })
  stub.state.failWrites = false
  stub.state.alerts.length = 0
  quiet(() => listener(launchTap('fresh', { eventId: 'evt-new', pushId: 'fresh' })))
  assert.ok(!stub.state.navigations.includes('evt-new'))
  const tap = await lastTap()
  assert.equal(tap?.result, 'too many taps could not be saved')
  assert.match(String(stub.state.alerts.at(-1)?.[1]), /Restart the app/)
})
test('F3: a failed read is still reported as unreadable', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.failReads = true
  quiet(() => stub.state.listeners[0](launchTap('r1', { eventId: 'evt', pushId: 'r1' })))
  assert.deepEqual(stub.state.navigations, [])
  assert.equal((await lastTap())?.result, 'tap record unreadable')
})
test('F3: a non-string action is shown as malformed with its type, and a missing one as none given', async () => {
  for (const [action, shown] of [
    [123, 'malformed (number, not text)'],
    [{}, 'malformed (object, not text)'],
    [undefined, 'none given'],
    ['none', '"none"'],
  ] as const) {
    stub.disk.clear()
    const hook = await newProcess()
    const tap = launchTap(`a-${String(shown)}`, { eventId: 'evt', pushId: `a-${String(shown)}` }) as Record<
      string,
      unknown
    >
    if (action === undefined) delete tap.actionIdentifier
    else tap.actionIdentifier = action
    stub.state.last = tap
    quiet(hook)
    assert.equal((await lastTap())?.action, shown)
  }
})

// Adversary r24 follow-ups: a held-back delivery alerts once per process; Try again still re-checks.
const pressTryAgain = () => {
  const buttons = stub.state.alerts.at(-1)?.[2] as { onPress?: () => void; text: string }[] | undefined
  const retry = buttons?.find((b) => b.text === 'Try again')
  assert.ok(retry?.onPress, 'the alert offers Try again')
  retry.onPress()
}
test('r24: held back with an unreadable record, the second sighting adds no alert, and Try again opens once reads work', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  const tap = launchTap('h1', { eventId: 'evt-h', pushId: 'h1' })
  stub.state.last = tap
  stub.state.failReads = true
  quiet(hook)
  quiet(() => stub.state.listeners[0](tap))
  assert.equal(stub.state.alerts.length, 1)
  assert.deepEqual(stub.state.navigations, [])
  stub.state.failReads = false
  quiet(pressTryAgain)
  assert.deepEqual(stub.state.navigations, ['evt-h'])
  quiet(() => stub.state.listeners[0](tap))
  assert.deepEqual(stub.state.navigations, ['evt-h'], 'opened once')
})
test('r24: Try again while still unreadable shows the alert again (the user asked)', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  stub.state.last = launchTap('h2', { eventId: 'evt-h2', pushId: 'h2' })
  stub.state.failReads = true
  quiet(hook)
  quiet(pressTryAgain)
  assert.equal(stub.state.alerts.length, 2)
  assert.deepEqual(stub.state.navigations, [])
})
test('r24: in the full state, the same delivery seen twice shows one alert', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.failWrites = true
  const listener = stub.state.listeners[0]
  quiet(() => {
    for (let i = 0; i < 2000; i++) listener(launchTap(`f${i}`, { eventId: 'evt', pushId: `f${i}` }))
  })
  stub.state.failWrites = false
  stub.state.alerts.length = 0
  const fresh = launchTap('f-new', { eventId: 'evt-new', pushId: 'f-new' })
  quiet(() => listener(fresh))
  quiet(() => listener(fresh))
  assert.equal(stub.state.alerts.length, 1)
})

test('a data container of the wrong type shows its keys as unknown, never as none', async () => {
  for (const data of ['str', 5, ['a', 'b']]) {
    stub.disk.clear()
    const hook = await newProcess()
    const tap = launchTap(`w-${JSON.stringify(data)}`, {}) as any
    tap.notification.request.content.data = data
    stub.state.last = tap
    quiet(hook)
    const shown = await lastTap()
    assert.equal(shown?.result, 'malformed response')
    assert.deepEqual(shown?.contentKeys, ['unknown'])
  }
})
