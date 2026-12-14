import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r30 (harness from r26): constructed responses, stubbed MMKV and router, expo-notifications and React. Harness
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
export const useRouter = () => ({ navigate: (a) => { if (state.failNav) throw new Error('nav failed'); state.navigations.push(a.params.id) } })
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

let processes = 2000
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

const shown = (last: any) => (last.useLastTap as unknown as () => any)()

test('R30-1: with two hook instances mounted, unmounting the newer one leaves Try again working through the older, still mounted one', async () => {
  stub.disk.clear()
  const { hook } = await newProcess()
  quiet(hook) // instance A, ready
  const cleanupA = stub.state.cleanup
  const listenerA = stub.state.listeners[0]
  quiet(hook) // instance B, ready
  const cleanupB = stub.state.cleanup
  stub.state.failNav = true
  quiet(() => listenerA(launchTap('n-1', { data: { eventId: 'evt-1', pushId: 'p1' } })))
  assert.equal(stub.state.alerts.at(-1)?.[0], 'Could not open the event')
  cleanupB() // B unmounts; A is still mounted and ready
  stub.state.failNav = false
  const buttons = stub.state.alerts.at(-1)[2] as { text: string; onPress?: () => void }[]
  quiet(() => buttons.find((b) => b.text === 'Try again')?.onPress?.())
  void cleanupA
  assert.deepEqual(
    stub.state.navigations,
    ['evt-1'],
    'Try again did nothing although a ready hook instance is still mounted',
  )
})

for (const [name, response] of [
  ['null', null],
  ['undefined', undefined],
] as const) {
  test(`R30-2: a ${name} response is unreadable: event id and action are unknown, not none`, async () => {
    stub.disk.clear()
    const { hook, last } = await newProcess()
    quiet(hook)
    quiet(() => stub.state.listeners[0](response))
    assert.equal(stub.state.alerts.at(-1)?.[0], 'Event not found')
    const tap = shown(last)
    assert.notEqual(tap?.eventId, 'none', `event id line says "${tap?.eventId}"`)
    assert.notEqual(tap?.action, 'none given', `action line says "${tap?.action}"`)
  })
}
