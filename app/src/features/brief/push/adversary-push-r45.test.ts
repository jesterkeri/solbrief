import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r45 (harness copied from adversary-push-r35.test.ts). Harness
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

// Spec 3 limit (c): "an old tap may act again once 2,000 or more newer distinct taps were saved after it".
// A readable bad tap with a string identifier is saved under two keys (its error key and its identity key) in
// the same 2,000-key record the opened taps live in, so 1,000 newer bad taps push an opened tap out of the
// record, and Android's replay of its launch intent in a new process opens its card a second time.
test('R45-1: an opened tap is still remembered after 1,000 newer distinct bad taps were saved', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const listener = stub.state.listeners[0]
  const opened = launchTap('n-open', { eventId: 'evt-open', pushId: 'p-open' })
  quiet(() => listener(opened))
  assert.deepEqual(stub.state.navigations, ['evt-open'])
  for (let i = 0; i < 1000; i++) {
    quiet(() => listener(launchTap(`bad-${i}`, { pushId: `p${i}` })))
  }
  const hook2 = await newProcess()
  stub.state.last = opened // Android replays the old launch intent in the new process
  quiet(hook2)
  assert.deepEqual(stub.state.navigations, [], 'an already opened tap opened again after only 1,000 newer taps')
})

// Codex day1 r11 F1: a record saved by an older build (MMKV key 'handled') holding an opened tap and 1,000
// bad-tap keys in 196ccf0's unprefixed format. Changed (disclosed): Codex's test made the opened tap's
// legacy entry by opening it with the current build and reading 'handled'; the current build saves
// opened taps under 'opened', so its saved key is moved into 'handled' to build the legacy record.
// Codex's assertion is unchanged.
test('a legacy handled record with bad-tap keys cannot evict an opened tap after fewer than 2000 newer opens', async () => {
  stub.disk.clear()
  const oldHook = await newProcess()
  quiet(oldHook)
  const opened = launchTap('legacy-open', { eventId: 'evt-open', pushId: 'p-open' })
  quiet(() => stub.state.listeners[0](opened))
  const legacy = JSON.parse(stub.disk.get('opened')) as string[]
  stub.disk.delete('opened')
  for (let i = 0; i < 1000; i++) legacy.push(JSON.stringify([`bad-${i}`, 1765000000000, '../bad', `p${i}`]))
  stub.disk.set('handled', JSON.stringify(legacy))
  const newHook = await newProcess()
  quiet(newHook)
  for (let i = 0; i < 1000; i++)
    quiet(() => stub.state.listeners[0](launchTap(`new-${i}`, { eventId: `evt-${i}`, pushId: `new-p${i}` })))
  const restarted = await newProcess()
  stub.state.last = opened
  quiet(restarted)
  assert.deepEqual(stub.state.navigations, [])
})

// Codex day1 r11 F2, policy taken (disclosed, assertion inverted): a key in an older build's record
// cannot be told from an opened tap, so it counts as handled and the delivery does not open again (at
// most once wins). Codex's test expected it to open; this one asserts the stated policy instead.
test('a key in an older build record counts as handled: the delivery does not open again', async () => {
  stub.disk.clear()
  const rawKey = JSON.stringify(['same-id', 1765000000000, 'evt-good', 'p-good'])
  stub.disk.set('handled', JSON.stringify([rawKey]))
  const hook = await newProcess()
  quiet(hook)
  quiet(() => stub.state.listeners[0](launchTap('same-id', { eventId: 'evt-good', pushId: 'p-good' })))
  assert.deepEqual(stub.state.navigations, [])
})

test('the older build record is never written: new opened and bad taps go to their own records', async () => {
  stub.disk.clear()
  stub.disk.set('handled', JSON.stringify(['k-old']))
  const hook = await newProcess()
  quiet(hook)
  // Every attempted write is recorded, failed ones too (Codex day1 r12 F1: an unchanged final value
  // does not prove the record was never written).
  stub.state.writes = []
  quiet(() => stub.state.listeners[0](launchTap('n1', { eventId: 'evt-n1', pushId: 'p-n1' })))
  quiet(() => stub.state.listeners[0](launchTap('n2', { eventId: '../bad', pushId: 'p-n2' })))
  stub.state.failWrites = true
  quiet(() => stub.state.listeners[0](launchTap('n3', { eventId: 'evt-n3', pushId: 'p-n3' })))
  quiet(() => stub.state.listeners[0](launchTap('n4', { eventId: '../bad2', pushId: 'p-n4' })))
  stub.state.failWrites = false
  const writes = stub.state.writes as string[]
  stub.state.writes = undefined
  assert.ok(writes.includes('opened') && writes.includes('errors'), `writes: ${JSON.stringify(writes)}`)
  assert.ok(!writes.includes('handled'), `the frozen record was written: ${JSON.stringify(writes)}`)
  assert.equal(stub.disk.get('handled'), JSON.stringify(['k-old']))
  assert.equal(JSON.parse(stub.disk.get('opened')).length, 1)
  assert.ok(JSON.parse(stub.disk.get('errors')).length >= 1)
})
