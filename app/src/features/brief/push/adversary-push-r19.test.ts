import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r19. Harness from codex-day1-r2.test.ts, plus a
// failing read, and a real "new process": importing the hook with ?p=N gives it, and every app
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

const SPOOF = 'x\nresult: opened event card'
const screenText = (t: any) =>
  [
    `result: ${t.result}`,
    `event id: ${t.eventId} (from ${t.source})`,
    `action: ${t.action}`,
    `data keys: ${t.contentKeys.join(', ') || 'none'}`,
    `android data keys: ${t.remoteKeys.join(', ') || 'none'}`,
    `at: ${t.at}`,
  ].join('\n')

test('a hostile eventId cannot forge a "result:" line in the on-screen diagnostic', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.listeners[0](launchTap('spoof-1', { eventId: SPOOF }))
  assert.deepEqual(stub.state.navigations, [])
  const lastTapUrl: string = `./last-tap.ts?p=${processes}`
  const lt = (await import(lastTapUrl)) as typeof import('./last-tap.ts')
  const tap = lt.useLastTap()
  assert.ok(tap)
  const lines = screenText(tap).split('\n')
  assert.equal(lines.filter((l) => l.startsWith('result:')).length, 1, `diagnostic lines: ${JSON.stringify(lines)}`)
})

test('a hostile data key cannot forge a "result:" line in the on-screen diagnostic', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  hook()
  stub.state.listeners[0](launchTap('spoof-2', { eventId: 'bad id', ['k\nresult: opened event card']: 1 }))
  const lastTapUrl: string = `./last-tap.ts?p=${processes}`
  const lt = (await import(lastTapUrl)) as typeof import('./last-tap.ts')
  const lines = screenText(lt.useLastTap()).split('\n')
  assert.equal(lines.filter((l) => l.startsWith('result:')).length, 1, `diagnostic lines: ${JSON.stringify(lines)}`)
})
