import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r38 harness (copied from r36; was r35 (R35-1: a hook whose setup throws leaves its opener behind; R35-2: handling one tap clears the pending last response of another) (harness copied from codex-day1-r7.test.ts). Was: Codex day1 r7 findings 1-3 (harness copied from codex-day1-r6.test.ts). Was: Codex day1 r6 findings 1-3 (regressions; constructed responses, stubbed MMKV and router). Harness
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
export const addNotificationResponseReceivedListener = (l) => { if (state.addThrow) throw state.addThrow; state.listeners.push(l); return { remove() { if (state.removeThrow) throw state.removeThrow } } }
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
  stub.state.addThrow = undefined
  stub.state.removeThrow = undefined
  const url: string = `./use-notification-deep-link.ts?p=${++processes}`
  const mod = (await import(url)) as typeof import('./use-notification-deep-link.ts')
  return mod.useNotificationDeepLink
}

const quiet = <T>(fn: () => T): T => {
  const warn = console.warn
  console.warn = () => {}
  try {
    return fn()
  } finally {
    console.warn = warn
  }
}
void quiet

// Adversary r38.
// R38-1. Spec 3(i): "a bad tap the app cannot tell apart from other bad taps (a malformed one without a
// string identifier, or a well-formed one with neither identifier nor date) shows 'Event not found' again
// each time it is delivered again; any other bad tap shows it once". A response whose data getter throws
// but whose notification identifier is a readable string is neither of those, yet the unreadable-response
// path never dedupes: the same delivery shows "Event not found" on every redelivery.
test('R38-1: an unreadable response with a string identifier shows "Event not found" once per delivery', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const content = {}
  Object.defineProperty(content, 'data', {
    enumerable: true,
    get() {
      throw new Error('hostile getter')
    },
  })
  const response = {
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: { date: 1_700_000_000_038, request: { content, identifier: 'msg-r38-1' } },
  }
  stub.state.listeners[0](response)
  stub.state.listeners[0](response)
  const notFound = stub.state.alerts.filter((a: unknown[]) => a[0] === 'Event not found')
  assert.equal(
    notFound.length,
    1,
    'the same identified delivery showed "Event not found" ' + notFound.length + ' times',
  )
})

// Codex day1 r10 F1 (its reproduction, kept), then both directions, distinct deliveries and a later valid
// observation. One "Event not found" per notification identity (string identifier and date), whether a
// given observation of it was readable or not; an error never stops a later valid observation opening.
const TAP = 'expo.modules.notifications.actions.DEFAULT'
const changing = (identifier: string, date: number, order: ('throw' | 'bad' | 'good')[]) => {
  let reads = 0
  const content = {
    get data() {
      const step = order[Math.min(reads++, order.length - 1)]
      if (step === 'throw') throw new Error('unreadable')
      return step === 'bad' ? { eventId: '../bad', pushId: 'p1' } : { eventId: 'evt-1', pushId: 'p1' }
    },
  }
  return { actionIdentifier: TAP, notification: { date, request: { identifier, content } } }
}
const notFoundCount = () => stub.state.alerts.filter((a: unknown[]) => a[0] === 'Event not found').length

test('Codex day1 r10 F1: a bad delivery first unreadable then readable is shown once', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const response = changing('same-delivery', 1700000000000, ['throw', 'bad'])
  quiet(() => stub.state.listeners[0](response))
  quiet(() => stub.state.listeners[0](response))
  assert.equal(notFoundCount(), 1)
})

test('Codex day1 r10 F1: a bad delivery first readable then unreadable is shown once', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const response = changing('same-delivery-2', 1700000000000, ['bad', 'throw'])
  quiet(() => stub.state.listeners[0](response))
  quiet(() => stub.state.listeners[0](response))
  assert.equal(notFoundCount(), 1)
})

test('Codex day1 r10 F1: deliveries with different identifiers or dates each show their own error', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  quiet(() => stub.state.listeners[0](changing('a', 1700000000000, ['throw'])))
  quiet(() => stub.state.listeners[0](changing('b', 1700000000000, ['bad'])))
  quiet(() => stub.state.listeners[0](changing('a', 1700000000001, ['bad'])))
  assert.equal(notFoundCount(), 3)
})

test('Codex day1 r10 F1: after an unreadable and a readable bad observation, a valid one still opens', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const response = changing('same-delivery-3', 1700000000000, ['throw', 'bad', 'good'])
  quiet(() => stub.state.listeners[0](response))
  quiet(() => stub.state.listeners[0](response))
  quiet(() => stub.state.listeners[0](response))
  assert.equal(notFoundCount(), 1)
  assert.deepEqual(stub.state.navigations, ['evt-1'])
})

test('Codex day1 r10 F1: distinct readable bad deliveries sharing an identifier and date each show their error', async () => {
  stub.disk.clear()
  const hook = await newProcess()
  quiet(hook)
  const bad = (eventId: string) => ({
    actionIdentifier: TAP,
    notification: {
      date: 1700000000000,
      request: { identifier: 'tag-1', content: { data: { eventId, pushId: 'p1' } } },
    },
  })
  quiet(() => stub.state.listeners[0](bad('../a')))
  quiet(() => stub.state.listeners[0](bad('../b')))
  quiet(() => stub.state.listeners[0](bad('../a')))
  assert.equal(notFoundCount(), 2)
})
