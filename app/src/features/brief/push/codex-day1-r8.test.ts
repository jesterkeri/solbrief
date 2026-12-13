import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Codex day1 r8 findings F1 and F2 (harness copied from adversary-push-r38; was r35 (R35-1: a hook whose setup throws leaves its opener behind; R35-2: handling one tap clears the pending last response of another) (harness copied from codex-day1-r7.test.ts). Was: Codex day1 r7 findings 1-3 (harness copied from codex-day1-r6.test.ts). Was: Codex day1 r6 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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

// Adversary r38.
// R38-1. Spec 3(i): "a bad tap the app cannot tell apart from other bad taps (a malformed one without a
// string identifier, or a well-formed one with neither identifier nor date) shows 'Event not found' again
// each time it is delivered again; any other bad tap shows it once". A response whose data getter throws
// but whose notification identifier is a readable string is neither of those, yet the unreadable-response
// path never dedupes: the same delivery shows "Event not found" on every redelivery.
// Codex day1 r8 F2: with writes failing, 2000 earlier identified bad taps must not stop a new one from
// being remembered; its second delivery shows nothing.
test('F2: an identified bad tap after 2000 unsaved bad taps is alerted once', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  stub.state.failWrites = true
  for (let i = 0; i < 2000; i++) {
    quiet(() =>
      stub.state.listeners[0]({
        notification: { date: i, request: { identifier: `bad-${i}`, content: { data: { eventId: '' } } } },
      }),
    )
  }
  stub.state.alerts.length = 0
  const bad = { notification: { date: 2001, request: { identifier: 'last-bad', content: { data: { eventId: '' } } } } }
  quiet(() => stub.state.listeners[0](bad))
  quiet(() => stub.state.listeners[0](bad))
  assert.equal(stub.state.alerts.length, 1)
})

// Codex day1 r8 F1: the diagnostic lists the source's own enumerable data keys, nothing it inherited.
test("F1: the diagnostic keeps the source data object's own enumerable keys", async () => {
  const mod = await import('./notification-event-id.ts')
  const data = Object.create({ eventId: 'evt-1' })
  const response = { notification: { request: { content: { data } } } }
  const snapshot = mod.snapshot(response)
  assert.deepEqual(mod.describeResponse(snapshot as any).contentKeys, Object.keys(data))
})

test('F1b: a non-enumerable own eventId or remote body is not listed as a key', async () => {
  const mod = await import('./notification-event-id.ts')
  const data = {}
  Object.defineProperty(data, 'eventId', { value: 'evt-1', enumerable: false })
  const remote = { other: 1 }
  Object.defineProperty(remote, 'body', { value: '{}', enumerable: false })
  const response = { notification: { request: { content: { data }, trigger: { remoteMessage: { data: remote } } } } }
  const d = mod.describeResponse(mod.snapshot(response) as any)
  assert.deepEqual(d.contentKeys, [])
  assert.deepEqual(d.remoteKeys, ['other'])
})
