import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r49c (harness copied from adversary-push-r35.test.ts). Harness
// from codex-day1-r4.test.ts: a failing read or write, and a real "new process": importing the hook with ?p=N gives it, and every app
// module it imports, fresh module state (the disk map is shared, as MMKV's file would be).
const stubs = `
export const disk = new Map()
export const createMMKV = () => ({
  getString: (k) => { if (state.failReads) throw new Error('read failed'); return disk.get(k) },
  set: (k, v) => { state.writes?.push(k); if (state.failWrites) throw new Error('disk full'); disk.set(k, v) },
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

// Adversary r49c. 196ccf0 keyed a tap by [identifier, date, eventId ?? null, pushId ?? null], where an
// empty, null, numeric or disagreeing eventId or pushId came out as null. The new build keys such a field as
// {invalid:true}, so the key an older build saved in 'handled' never matches: the same delivery, replayed
// after the upgrade, shows "Event not found" a second time (spec 3 i, k).
const oldKey = (id: string, eventId: unknown, pushId: unknown) => JSON.stringify([id, 1765000000000, eventId, pushId])

test('r49c: an empty eventId an older build already showed "Event not found" for is not shown again after the upgrade', async () => {
  stub.disk.clear()
  stub.disk.set('handled', JSON.stringify([oldKey('bad-empty', null, null)]))
  const hook = await newProcess()
  stub.state.last = launchTap('bad-empty', { eventId: '' })
  quiet(hook)
  const notFound = stub.state.alerts.filter((a: unknown[]) => a[0] === 'Event not found')
  assert.equal(notFound.length, 0, 'Event not found shown again for a delivery the older build already showed it for')
})

test('r49c: a delivery an older build opened (empty pushId) shows no error after the upgrade', async () => {
  stub.disk.clear()
  stub.disk.set('handled', JSON.stringify([oldKey('opened-old', 'evt-1', null)]))
  const hook = await newProcess()
  stub.state.last = launchTap('opened-old', { eventId: 'evt-1', pushId: '' })
  quiet(hook)
  const notFound = stub.state.alerts.filter((a: unknown[]) => a[0] === 'Event not found')
  assert.equal(notFound.length, 0, 'Event not found shown for a delivery the older build opened')
})
