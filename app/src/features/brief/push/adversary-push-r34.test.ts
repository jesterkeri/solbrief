import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { register } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

// Adversary r34 (harness copied from codex-day1-r7.test.ts). Was: Codex day1 r7 findings 1-3 (harness copied from codex-day1-r6.test.ts). Was: Codex day1 r6 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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
// V8 slices point into their parent, so a short event id can keep a large string alive. Measured by heap size
// because a string cannot be held by a WeakRef. Only the slice leaves cut(); the parent has no other reference.
const cut = (): string => ('e'.repeat(20_000_000) + 'tail').slice(0, 20)

test('R34-1: a Try again alert keeps no large string alive behind the event id it holds', async () => {
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  stub.disk.clear()
  const hook = await newProcess()
  stub.state.navThrow = new Error('navigator busy')
  gc()
  const before = process.memoryUsage().heapUsed + process.memoryUsage().external
  stub.state.last = launchTap('m1', { eventId: cut(), pushId: 'p1' })
  quiet(hook)
  stub.state.last = null
  assert.equal(stub.state.alerts.length, 1, 'expected the Could not open alert')
  await new Promise((r) => setTimeout(r, 0))
  ;/x/.exec('x') // V8 keeps the last regexp subject alive; replace it so only the app's references remain
  gc()
  const after = process.memoryUsage().heapUsed + process.memoryUsage().external
  assert.ok(after - before < 5_000_000, `the alert keeps ${after - before} bytes alive behind a 20 character event id`)
})

// Spec 7: test-only code does not ship. Metro does not drop unused exports, so a function that only a test
// calls is in the APK. Any exported value under src/features/brief that no shipped file refers to (its own
// definition aside) and that a test does refer to is test-only code. parseMaintainerMemo is the memo reader
// for the backend watcher; the app only builds memos.
test('R34-2: no exported function in src/features/brief is used only by tests', () => {
  const root = new URL('../../../', import.meta.url).pathname // src/
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(dir, e.name)] : [],
    )
  const files = walk(root)
  const isTest = (f: string) => /\.test\.tsx?$/.test(f)
  const shipped = files.filter((f) => !isTest(f)).map((f) => ({ f, text: readFileSync(f, 'utf8') }))
  const tests = files.filter(isTest).map((f) => readFileSync(f, 'utf8'))
  const testOnly: string[] = []
  for (const { f, text } of shipped.filter(({ f }) => f.includes('/features/brief/'))) {
    for (const m of text.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)) {
      const name = m[1]
      const word = new RegExp(`\\b${name}\\b`, 'g')
      const uses = shipped.reduce((n, s) => n + (s.text.match(word)?.length ?? 0), 0) - 1 // minus the definition
      if (uses === 0 && tests.some((t) => word.test(t))) testOnly.push(`${f.replace(root, 'src/')}: ${name}`)
    }
  }
  assert.deepEqual(testOnly, [], 'exported only for tests, so it ships unused')
})
