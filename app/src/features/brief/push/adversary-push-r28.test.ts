import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// Adversary r28 (harness from r26): constructed responses, stubbed MMKV and router, expo-notifications and React. Harness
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

test('R28-1: Try again works on the currently mounted hook after the hook component was remounted', async () => {
  stub.disk.clear()
  const { hook } = await newProcess()
  stub.state.refOverride = { current: null } // instance 1 of the component that calls the hook
  quiet(hook)
  stub.state.failNav = true
  stub.state.listeners[0](launchTap('live-1', { data: { eventId: 'evt-m', pushId: 'p-m' } }))
  assert.equal(stub.state.alerts.at(-1)?.[0], 'Could not open the event')
  // the component unmounts and a new instance mounts while the alert is still showing
  stub.state.cleanup()
  stub.state.refOverride = { current: null } // instance 2 (each instance has its own ref)
  quiet(hook)
  stub.state.failNav = false
  const buttons = stub.state.alerts.at(-1)?.[2] as { text: string; onPress?: () => void }[]
  buttons.find((b) => b.text === 'Try again')?.onPress?.()
  assert.deepEqual(stub.state.navigations, ['evt-m'])
})

test('R28-2: diagnostic does not call an event id "none" when the container that could hold it was unreadable', async () => {
  stub.disk.clear()
  const { hook, last } = await newProcess()
  quiet(hook)
  // content.data is a string: the app could not read it, so it cannot know there is no eventId.
  stub.state.listeners[0](launchTap('bad-1', { data: 'eventId=evt-1' }))
  const shown = (last.useLastTap as unknown as () => ReturnType<typeof last.useLastTap>)()
  assert.equal(shown?.contentKeys[0], 'unknown')
  assert.notEqual(shown?.eventId, 'none', `event id line says "${shown?.eventId}" though its container was unreadable`)
})

test('R28-3: nothing exported from notification-event-id.ts exists only for tests', () => {
  const root = new URL('../../../', import.meta.url).pathname
  const files: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = dir + '/' + e.name
      if (e.isDirectory()) walk(p)
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(p)
    }
  }
  walk(root)
  // Corrected by the author twice. The rule in the title: every value notification-event-id.ts exports
  // is used by some other shipped file (adversary r31 showed that checking two fixed names was weaker).
  const self = files.find((f) => f.endsWith('/push/notification-event-id.ts'))!
  const own = readFileSync(self, 'utf8')
  const others = files
    .filter((f) => f !== self)
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n')
  const names = [...own.matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm)].map((m) => m[1]!)
  assert.ok(names.length > 0, 'found no exports to check')
  for (const name of names) {
    assert.ok(new RegExp(`\\b${name}\\b`).test(others), `${name} is exported but no shipped code calls it (only tests)`)
  }
})
