import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r18: seeded fuzz of response shapes against the invariant below. Harness from codex-day1-r2.test.ts.
const stubs = `
export const disk = new Map() // stands in for MMKV's file: outlives a simulated process restart
export const createMMKV = () => ({ getString: (k) => disk.get(k), set: (k, v) => { if (state.failWrites) throw new Error('disk full'); disk.set(k, v) } })
export const state = { listeners: [], navigations: [], alerts: [], last: null }
export const useSyncExternalStore = () => null
export const useRef = (v) => (state.ref ??= { current: v })
export const useEffect = (fn) => { state.cleanup = fn() }
export const useRouter = () => ({ navigate: (a) => { if (state.throwNext) { state.throwNext = false; throw new Error('navigator busy') } state.navigations.push(a.params.id) } })
export const useRootNavigationState = () => (state.notReady ? undefined : { key: 'k' })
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
    return next(new URL('../../../' + spec.slice(2) + '.ts', ${JSON.stringify(import.meta.url)}).href, ctx)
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
const { useNotificationDeepLink } = await import('./use-notification-deep-link.ts')

function freshProcess() {
  stub.state.ref = undefined
  stub.state.listeners.length = 0
  stub.state.navigations.length = 0
  stub.state.alerts.length = 0
  stub.state.last = null
  stub.disk.clear()
}
let seed = 12345
const rnd = (n: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
  return seed % n
}
const VALUES: unknown[] = [
  'evt-a',
  'evt-b',
  '',
  null,
  undefined,
  7,
  {},
  [],
  ['evt-a'],
  'evt a',
  'evt-a\n',
  'é',
  'x'.repeat(64),
  'x'.repeat(65),
  true,
  new String('evt-a'),
]
const pickv = () => VALUES[rnd(VALUES.length)]
const isGood = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v)

test('fuzz: navigates exactly when every place that has an eventId holds the same valid one', () => {
  for (let i = 0; i < 4000; i++) {
    freshProcess()
    const c = pickv(),
      r = pickv(),
      b = pickv()
    const content: any = rnd(4) === 0 ? undefined : {}
    if (content && rnd(3)) content.eventId = c
    const remoteData: any = rnd(4) === 0 ? undefined : {}
    if (remoteData && rnd(3)) remoteData.eventId = r
    if (remoteData && rnd(2))
      remoteData.body = rnd(5) === 0 ? 'not json' : JSON.stringify(rnd(6) === 0 ? [b] : { eventId: b })
    const response = {
      actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
      notification: {
        date: 1765000000000 + i,
        request: {
          content: { data: content },
          identifier: `id-${i}`,
          trigger: { remoteMessage: { data: remoteData }, type: 'push' },
        },
      },
    }
    // expected: collect places that "have" the field (non-null/undefined), after JSON round trip for body
    const places: unknown[] = []
    // Codex day1 r3 F2: a present null is invalid, not absent. Only a missing key (undefined) is absent.
    const has = (v: unknown) => v !== undefined
    if (content && has(content.eventId)) places.push(content.eventId)
    if (remoteData && has(remoteData.eventId)) places.push(remoteData.eventId)
    if (remoteData && typeof remoteData.body === 'string') {
      try {
        const p = JSON.parse(remoteData.body)
        if (p && typeof p === 'object' && has(p.eventId)) places.push(p.eventId)
      } catch {}
    }
    // Codex day1 r4 F3: a body that is not a JSON object makes the response malformed.
    let bodyOk = true
    if (remoteData && typeof remoteData.body === 'string') {
      try {
        const p = JSON.parse(remoteData.body)
        bodyOk = typeof p === 'object' && p !== null && !Array.isArray(p)
      } catch {
        bodyOk = false
      }
    }
    const expectOpen = bodyOk && places.length > 0 && places.every((p) => isGood(p) && p === places[0])
    stub.state.last = response
    assert.doesNotThrow(() => useNotificationDeepLink())
    const nav = stub.state.navigations.length
    assert.equal(nav, expectOpen ? 1 : 0, JSON.stringify({ response, places }))
    if (!expectOpen) assert.equal(stub.state.alerts.length, 1, JSON.stringify(response))
    else assert.equal(stub.state.navigations[0], places[0])
  }
})
