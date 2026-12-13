import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r29 (harness from r26): constructed responses, stubbed MMKV and router, expo-notifications and React. Harness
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

for (const [name, response] of [
  ['a string', 'eventId=evt-1'],
  ['a number', 42],
  ['an array', [{ eventId: 'evt-1' }]],
] as const) {
  test(`R29-1: a response that is ${name} is unreadable: event id and action are unknown, not none`, async () => {
    stub.disk.clear()
    const { hook, last } = await newProcess()
    quiet(hook)
    quiet(() => stub.state.listeners[0](response))
    assert.equal(stub.state.alerts.at(-1)?.[0], 'Event not found')
    assert.deepEqual(stub.state.navigations, [])
    const tap = shown(last)
    // The app could read nothing, so data keys are already shown as unknown; the other lines must agree.
    assert.equal(tap?.contentKeys[0], 'unknown')
    assert.notEqual(
      tap?.eventId,
      'none',
      `event id line says "${tap?.eventId}" though the whole response was unreadable`,
    )
    assert.notEqual(
      tap?.action,
      'none given',
      `action line says "${tap?.action}" though the whole response was unreadable`,
    )
  })
}

test('R29-2: when 2000 bad taps (none opened) could not be saved, the held-back alert does not claim they were opened', async () => {
  stub.disk.clear()
  const { hook } = await newProcess()
  quiet(hook)
  stub.state.failWrites = true
  for (let i = 0; i < 2000; i++) {
    quiet(() => stub.state.listeners[0](launchTap(`bad-${i}`, { data: { eventId: '../x', pushId: `p${i}` } })))
  }
  assert.deepEqual(stub.state.navigations, [])
  stub.state.alerts.length = 0
  quiet(() => stub.state.listeners[0](launchTap('good-1', { data: { eventId: 'evt-ok', pushId: 'pg' } })))
  // Changed after Codex day1 r8 F2: unsaved bad taps are kept in their own bounded set, so they no
  // longer fill the record that opening taps rely on, and the good tap is not held back at all.
  // The held-back alert's wording ("could not save its record of recent notification taps") still
  // makes no claim that anything was opened.
  assert.deepEqual(stub.state.alerts, [])
  assert.deepEqual(stub.state.navigations, ['evt-ok'])
})
