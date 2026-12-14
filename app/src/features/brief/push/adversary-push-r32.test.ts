import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

// Adversary r32 (harness from r26): constructed responses, stubbed MMKV and router, expo-notifications and React. Harness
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
export const useRouter = () => ({ navigate: (a) => { if (state.failNav) throw state.navThrow ?? new Error('nav failed'); state.navigations.push(a.params.id) } })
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

// A getter on a wrong-type container (an array standing where an object belongs) must be read at most once:
// the snapshot copies only objects, so a non-object container is passed on as it is.
const counted = (name: string, value: unknown, counts: Record<string, number>) => {
  const a: any = []
  Object.defineProperty(a, name, {
    enumerable: true,
    get() {
      counts[name] = (counts[name] ?? 0) + 1
      return value
    },
  })
  return a
}
const validData = { eventId: 'evt-1', pushId: 'p1' }
const variants: [string, string, (counts: Record<string, number>) => any][] = [
  [
    'notification',
    'request',
    (c) => ({
      ...launchTap('n-1', { data: validData }),
      notification: counted('request', launchTap('n-1', { data: validData }).notification.request, c),
    }),
  ],
  [
    'request',
    'content',
    (c) => {
      const g: any = launchTap('n-1', { data: validData })
      return {
        ...g,
        notification: { ...g.notification, request: counted('content', g.notification.request.content, c) },
      }
    },
  ],
  [
    'content',
    'data',
    (c) => {
      const g: any = launchTap('n-1', { data: validData })
      return {
        ...g,
        notification: {
          ...g.notification,
          request: { ...g.notification.request, content: counted('data', validData, c) },
        },
      }
    },
  ],
  [
    'trigger',
    'remoteMessage',
    (c) => {
      const g: any = launchTap('n-1', { data: validData })
      return {
        ...g,
        notification: {
          ...g.notification,
          request: { ...g.notification.request, trigger: counted('remoteMessage', { data: validData }, c) },
        },
      }
    },
  ],
  [
    'remoteMessage',
    'data',
    (c) => {
      const g: any = launchTap('n-1', { data: validData }, { remoteMessage: { data: {} }, type: 'push' })
      g.notification.request.trigger.remoteMessage = counted('data', validData, c)
      return g
    },
  ],
  [
    'remoteMessage.data',
    'body',
    (c) => {
      const g: any = launchTap('n-1', { data: validData }, { remoteMessage: { data: {} }, type: 'push' })
      g.notification.request.trigger.remoteMessage.data = counted('body', JSON.stringify(validData), c)
      return g
    },
  ],
]
for (const [container, field, build] of variants) {
  test(`R32-1: a wrong-type (array) ${container} container's "${field}" getter is read at most once`, async () => {
    stub.disk.clear()
    const { hook } = await newProcess()
    quiet(hook)
    const counts: Record<string, number> = {}
    quiet(() => stub.state.listeners[0](build(counts)))
    assert.equal(stub.state.alerts.at(-1)?.[0], 'Event not found')
    assert.ok((counts[field] ?? 0) <= 1, `"${field}" was read ${counts[field]} times`)
  })
}

test('R32-2: Try again acts on the one observation of the response, not on a second read of its getters', async () => {
  stub.disk.clear()
  const { hook } = await newProcess()
  quiet(hook)
  let reads = 0
  const data: any = { pushId: 'p1' }
  Object.defineProperty(data, 'eventId', { enumerable: true, get: () => (++reads === 1 ? 'evt-1' : 'evt-2') })
  stub.state.failNav = true
  quiet(() => stub.state.listeners[0](launchTap('n-1', { data })))
  assert.equal(stub.state.alerts.at(-1)?.[0], 'Could not open the event')
  stub.state.failNav = false
  const buttons = stub.state.alerts.at(-1)[2] as { text: string; onPress?: () => void }[]
  quiet(() => buttons.find((b) => b.text === 'Try again')?.onPress?.())
  assert.deepEqual(
    stub.state.navigations,
    ['evt-1'],
    `Try again opened ${stub.state.navigations} (eventId read ${reads} times)`,
  )
})

test('R32-3: an event id that is unknown is not also attributed to a place it came from', async () => {
  stub.disk.clear()
  const { hook, last } = await newProcess()
  quiet(hook)
  quiet(() =>
    stub.state.listeners[0](
      launchTap('n-1', { data: { eventId: 'evt-1', pushId: 'p1' } }, { remoteMessage: { data: { body: '[1]' } } }),
    ),
  )
  const t = shown(last)
  assert.match(t.eventId, /^unknown/)
  assert.equal(t.source, 'unknown', `the screen prints "event id: ${t.eventId} (from ${t.source})"`)
})
