import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r22 model-based fuzz. Harness from codex-day1-r2.test.ts, plus a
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
// A failed write logs a warning; keep the test output readable.
function quietly(fn: () => void) {
  const warn = console.warn
  console.warn = () => {}
  try {
    fn()
  } finally {
    console.warn = warn
  }
}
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

let seed = 12345
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]

test('fuzz: no delivery acts twice, a launch tap opens once, across restarts and read failures', async () => {
  for (let round = 0; round < 400; round++) {
    stub.disk.clear()
    const opened: Record<string, number> = {}
    let hook = await newProcess()
    const t0 = launchTap('m0-' + round, { eventId: 'L' + round, pushId: 'pl' + round })
    // Codex day1 r4: every action goes through run, and writes can fail too. Limit (b): a launch tap
    // opened while writes failed is not on disk, so a later process may open it again.
    let launchUnsaved = false
    const run = (fn: () => void) => {
      const before = stub.state.navigations.length
      quietly(fn)
      for (const id of stub.state.navigations.slice(before)) {
        opened[id] = (opened[id] ?? 0) + 1
        if (id === 'L' + round && stub.state.failWrites) launchUnsaved = true
      }
    }
    const flush = () => {
      stub.state.navigations.length = 0
    }
    stub.state.last = t0
    run(() => hook())
    let n = 0
    const log: string[] = []
    for (let step = 0; step < 24; step++) {
      const a = pick(['listener', 'listener', 'restart', 'rerun', 'failon', 'failoff', 'dupl', 'wfailon', 'wfailoff'])
      log.push(a)
      if (a === 'listener') {
        n++
        const id = 'E' + round + '_' + n
        const tap = launchTap('m-' + id, { eventId: id, pushId: 'p-' + id })
        stub.state.last = tap
        run(() => stub.state.listeners.at(-1)(tap))
        if (rnd() < 0.5) {
          run(() => stub.state.listeners.at(-1)(tap))
        } // duplicate delivery
        flush()
      } else if (a === 'restart') {
        const rf = stub.state.failReads
        const wf = stub.state.failWrites
        hook = await newProcess()
        stub.state.failReads = rf
        stub.state.failWrites = wf
        stub.state.last = t0
        run(() => hook())
      } else if (a === 'rerun') {
        run(() => hook())
      } else if (a === 'failon') stub.state.failReads = true
      else if (a === 'failoff') stub.state.failReads = false
      else if (a === 'dupl') run(() => stub.state.listeners.at(-1)(t0))
      else if (a === 'wfailon') stub.state.failWrites = true
      else if (a === 'wfailoff') stub.state.failWrites = false
    }
    stub.state.failReads = false
    stub.state.failWrites = false
    run(() => hook())
    for (const [id, c] of Object.entries(opened)) {
      if (id === 'L' + round && launchUnsaved) continue
      assert.ok(c <= 1, `round ${round} ${log.join()} : ${id} opened ${c} times`)
    }
    if (launchUnsaved) assert.ok((opened['L' + round] ?? 0) >= 1)
    else assert.equal(opened['L' + round], 1, `round ${round} ${log.join()} : launch tap opened ${opened['L' + round]}`)
  }
})
