import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r35 (R35-1: a hook whose setup throws leaves its opener behind; R35-2: handling one tap clears the pending last response of another) (harness copied from codex-day1-r7.test.ts). Was: Codex day1 r7 findings 1-3 (harness copied from codex-day1-r6.test.ts). Was: Codex day1 r6 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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

const tryAgain = () => {
  const buttons = stub.state.alerts.at(-1)[2] as { text: string; onPress?: () => void }[]
  quiet(() => buttons.find((b) => b.text === 'Try again')?.onPress?.())
}

// Spec 3: Try again runs the opening step of a currently mounted, ready instance; "with none mounted it
// does nothing". An instance whose effect threw (here: getLastNotificationResponse throws) never returns a
// cleanup, so React never runs one, and its opener stays in the module's list of live instances.
test('R35-1: Try again does nothing when the only instance that ever set up threw during setup (none mounted)', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook) // instance A, ready
  const cleanupA = stub.state.cleanup as () => void
  const listenerA = stub.state.listeners[0]
  stub.state.navThrow = new Error('navigator busy')
  quiet(() => listenerA(launchTap('n-1', { eventId: 'evt-1', pushId: 'p1' })))
  assert.equal(stub.state.alerts.at(-1)?.[0], 'Could not open the event')
  // instance B: expo-notifications' native call throws while B's effect runs
  stub.state.cleanup = undefined
  Object.defineProperty(stub.state, 'last', {
    configurable: true,
    get() {
      throw new Error('native module unavailable')
    },
    set() {},
  })
  try {
    quiet(hook)
  } catch {
    // the effect threw; React unmounts the tree without running a cleanup
  }
  Object.defineProperty(stub.state, 'last', { configurable: true, value: null, writable: true })
  if (typeof stub.state.cleanup === 'function') (stub.state.cleanup as () => void)() // B set up fine: unmount it
  cleanupA() // A unmounts: no instance is mounted now
  stub.state.navThrow = undefined
  tryAgain()
  assert.deepEqual(stub.state.navigations, [], 'Try again opened a card with no hook instance mounted')
})

// Spec 3: a tap that could not open is handled again when expo-notifications delivers it again, including
// "the effect running again". Expo hands back the last response until the app clears it, and clearing is
// blind. Handling delivery A (here by Try again) clears whatever is last, which is delivery B, still unopened.
test('R35-2: opening tap A does not stop expo-notifications re-delivering the unopened tap B on the next effect run', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const listener = stub.state.listeners[0]
  stub.state.navThrow = new Error('navigator busy')
  const a = launchTap('n-a', { eventId: 'evt-a', pushId: 'pa' })
  const b = launchTap('n-b', { eventId: 'evt-b', pushId: 'pb' })
  quiet(() => listener(a))
  const alertA = stub.state.alerts.at(-1)
  quiet(() => listener(b))
  stub.state.last = b // expo keeps the most recent response as the last one
  assert.equal(stub.state.alerts.length, 2)
  stub.state.navThrow = undefined
  const buttons = alertA[2] as { text: string; onPress?: () => void }[]
  quiet(() => buttons.find((x) => x.text === 'Try again')?.onPress?.()) // A opens
  assert.deepEqual(stub.state.navigations, ['evt-a'])
  // the effect runs again (router or ready changed): expo would hand back B if the app had not cleared it
  ;(stub.state.cleanup as () => void)()
  quiet(hook)
  assert.deepEqual(stub.state.navigations, ['evt-a', 'evt-b'], 'B never opened: handling A cleared B from expo')
})
