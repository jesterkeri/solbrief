import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r37 harness (copied from r36; was r35 (R35-1: a hook whose setup throws leaves its opener behind; R35-2: handling one tap clears the pending last response of another) (harness copied from codex-day1-r7.test.ts). Was: Codex day1 r7 findings 1-3 (harness copied from codex-day1-r6.test.ts). Was: Codex day1 r6 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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

// Adversary r37.
// R37-1. Spec 3(i): only a malformed response with no identifier and no date is shown again each time
// it is delivered again. One that has an identifier and a date (here a string data container, which
// real Expo never produces) is told apart, yet it is not deduped: the same delivery shows
// "Event not found" every time the effect runs again or the listener repeats it.
test('R37-1: a malformed response that has an identifier and a date shows "Event not found" once per delivery', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const response = {
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: { date: 1_700_000_000_000, request: { content: { data: 'not an object' }, identifier: 'msg-r37-1' } },
  }
  stub.state.listeners[0](response)
  stub.state.listeners[0](response)
  const notFound = stub.state.alerts.filter((a: unknown[]) => a[0] === 'Event not found')
  assert.equal(
    notFound.length,
    1,
    'the same identified delivery showed "Event not found" ' + notFound.length + ' times',
  )
})

// R37-2. Spec 4: "every field the app uses is read at most once per delivery ... also when one object is
// reachable from several places". The key names of a data object feed the diagnostic. One object that
// is both content.data and remoteMessage.data has its own keys enumerated twice, so a hostile object can
// answer differently each time and one observation shows two different key lists.
test('R37-2: one data object reachable twice has its keys enumerated once', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  let calls = 0
  const data = new Proxy(
    { eventId: 'evt-r37-2' },
    {
      ownKeys(target) {
        calls++
        return calls === 1 ? Reflect.ownKeys(target) : ['eventId', 'second']
      },
    },
  )
  stub.state.listeners[0]({
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: {
      date: 1_700_000_000_001,
      request: { content: { data }, identifier: 'msg-r37-2', trigger: { remoteMessage: { data } } },
    },
  })
  assert.equal(calls, 1, 'ownKeys ran ' + calls + ' times for one data object')
})
