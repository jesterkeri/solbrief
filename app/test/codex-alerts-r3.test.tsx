/// <reference types="jest" />
// Codex push alerts r3 on the phone. F3: a new push token is announced with the one it replaces. F4: an event's
// reasons come only from the brief of the current answers. F5: a brief that never answers does not hold up the page.
// F6: an alert about another event than Today's one says why. F7: a removal that failed by itself is said. F8: an app
// left open hears about a refused alert. F9: a damaged setting is not Off, and can be settled.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'

const mockDisk: Record<string, string> = {}
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({ getString: (k: string) => mockDisk[k], set: (k: string, v: string) => void (mockDisk[k] = v) }),
}))
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
  useFocusEffect: () => {},
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@/features/brief/brief-team-response', () => ({ BriefTeamResponse: () => null }))
let mockToken = 'ExponentPushToken[one]'
jest.mock('@/features/brief/push/push-notifications', () => ({
  registerForPushNotifications: async () => ({ status: 'granted', token: mockToken }),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const NOW = '2026-12-15T12:00:00.000Z'
const move = (token: string, pctMove: number) => ({
  evidence: { pctMove, source: 'coingecko' },
  id: `pm_${token}`,
  observedAt: NOW,
  subject: { token },
  type: 'price_move',
})
const brief = (push: string, ...tokens: string[]) => ({
  items: tokens.map((t) => ({ event: move(t, -40), push: t === push, reasons: [`You follow ${t}.`] })),
  now: NOW,
  push: `pm_${push}`,
  sample: false,
})
type Reply = { body?: object; status?: number } | 'hangs' | 'offline'
let answer: (url: string, init?: { body?: string; method?: string }) => Reply
const asked: { body: any; method: string; url: string }[] = []
global.fetch = jest.fn(async (url: string, init?: { body?: string; method?: string }) => {
  asked.push({ body: init?.body && JSON.parse(init.body), method: init?.method ?? 'GET', url })
  const r = answer(url, init)
  if (r === 'hangs') return new Promise(() => {})
  if (r === 'offline') throw new TypeError('Network request failed')
  const status = r.status ?? 200
  return { headers: { get: () => null }, json: async () => r.body ?? { ok: true }, ok: status < 300, status }
}) as unknown as typeof fetch

const { EMPTY_PROFILE } = require('@/features/brief/data/profile')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { SettingsUiAlerts } = require('@/features/settings/settings-ui-alerts')
const { setLastTap } = require('@/features/brief/push/last-tap')
const alerts = require('@/features/brief/push/alerts')
const me = (...tokens: string[]) => ({
  ...EMPTY_PROFILE,
  done: true,
  tokens,
  watch: { dev: false, market: true, work: false },
})
const restart = () => {
  let app: Record<string, any> = {}
  jest.isolateModules(() => {
    app = require('@/features/brief/push/alerts')
  })
  return app
}

let qc: QueryClient
const page = (id: string) => (
  <QueryClientProvider client={qc}>
    <BriefFeatureEvent eventId={id} />
  </QueryClientProvider>
)
beforeEach(() => {
  asked.length = 0
  mockToken = 'ExponentPushToken[one]'
  delete mockDisk['alerts:v1']
  alerts.$alerts.set({ asked: false, on: false, problem: null, token: null })
  $profile.set(me('JUP'))
  $replay.set(null)
  qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  answer = () => ({})
})
afterEach(() => qc.clear())

test('F4: after the answers change, an old alert opens the event without the old reasons', async () => {
  answer = (url) => ({
    body: url.includes('/events?id=')
      ? { event: move('JUP', -40), now: NOW }
      : url.includes('JUP')
        ? brief('JUP', 'JUP')
        : brief('SOL', 'SOL'),
  })
  const s = await render(page('pm_JUP'))
  expect(await screen.findByText('You follow JUP.')).toBeTruthy()
  await act(async () => $profile.set(me('SOL')))
  expect(await screen.findByText('No longer in your brief')).toBeTruthy()
  expect(screen.queryByText('You follow JUP.')).toBeNull()
  expect(screen.queryByText("Today's one")).toBeNull()
  await act(async () => s.unmount())
})

test('F5: a brief that never answers does not hold up the event, and there is a way to try again', async () => {
  jest.useFakeTimers({ now: Date.parse(NOW) })
  try {
    answer = (url) => (url.includes('/brief') ? 'hangs' : { body: { event: move('JUP', -40), now: NOW } })
    await render(page('pm_JUP'))
    await act(async () => jest.advanceTimersByTimeAsync(100))
    expect(screen.getByText('Checking your brief')).toBeTruthy()
    expect(screen.queryByText('No longer in your brief')).toBeNull()
    await act(async () => jest.advanceTimersByTimeAsync(15_000))
    expect(screen.getByText('We could not load your brief')).toBeTruthy()
    answer = (url) => (url.includes('/brief') ? { body: brief('JUP', 'JUP') } : 'offline')
    await fireEvent.press(screen.getByText('Try again'))
    await act(async () => jest.advanceTimersByTimeAsync(100))
    expect(screen.getByText('You follow JUP.')).toBeTruthy()
  } finally {
    jest.useRealTimers()
  }
})

test('F5: when nothing answers, the page ends with Try again', async () => {
  jest.useFakeTimers({ now: Date.parse(NOW) })
  try {
    answer = () => 'hangs'
    await render(page('pm_JUP'))
    await act(async () => jest.advanceTimersByTimeAsync(15_100))
    expect(screen.getByText('We could not find this event')).toBeTruthy()
    expect(screen.getByText('Try again')).toBeTruthy()
  } finally {
    jest.useRealTimers()
  }
})

test("F6: the page of an alert that was not about Today's one says why; opened from the brief it does not", async () => {
  answer = () => ({ body: brief('JUP', 'JUP', 'SOL') })
  const s = await render(page('pm_SOL'))
  expect(await screen.findByText('You follow SOL.')).toBeTruthy()
  expect(screen.queryByText(/An alert never repeats/)).toBeNull()
  await act(async () =>
    setLastTap({
      action: 'default',
      at: NOW,
      contentKeys: [],
      eventId: 'pm_SOL',
      remoteKeys: [],
      result: 'opened',
      source: 'x',
    }),
  )
  expect(screen.getByText(/An alert never repeats/)).toBeTruthy()
  await act(async () => s.unmount())
})

test('F3: a new push token is sent with the one it replaces, and a refusal means Off', async () => {
  mockDisk['profile:v1'] = JSON.stringify(me('JUP'))
  await alerts.turnOnAlerts(me('JUP'))
  mockToken = 'ExponentPushToken[two]'
  answer = (_url, init) =>
    init?.method === 'POST' ? { body: { after: 2, error: 'late', registered: false }, status: 409 } : {}
  const app = restart()
  await app.syncAlerts()
  expect(asked[1]!.body).toMatchObject({ replaces: 'ExponentPushToken[one]', token: 'ExponentPushToken[two]' })
  expect(app.$alerts.get()).toMatchObject({ on: false, stale: [], token: null })
})

test('F7: a removal tried again by itself that fails is not shown as On, and says why', async () => {
  await alerts.turnOnAlerts(me('JUP'))
  answer = () => 'offline'
  await alerts.turnOffAlerts()
  const app = restart()
  await app.syncAlerts()
  alerts.$alerts.set(app.$alerts.get())
  await render(<SettingsUiAlerts />)
  expect(screen.getByText('Not off yet')).toBeTruthy()
  expect(screen.queryByText('On')).toBeNull()
  expect(screen.getByText(/could not reach the server/)).toBeTruthy()
  answer = () => ({})
  await fireEvent.press(screen.getByRole('switch'))
  expect(await screen.findByText('Off')).toBeTruthy()
  expect(screen.queryByText(/could not reach the server/)).toBeNull()
})

test('F8: Settings left open hears about a refused alert within ten minutes', async () => {
  jest.useFakeTimers({ now: Date.parse(NOW) })
  AppState.currentState = 'active'
  try {
    function App() {
      alerts.useAlertsSync()
      return <SettingsUiAlerts />
    }
    await alerts.turnOnAlerts(me('JUP'))
    await render(<App />)
    await act(async () => jest.advanceTimersByTimeAsync(100))
    expect(screen.queryByText(/may not have reached/)).toBeNull()
    answer = () => ({ body: { lastAlertFailed: true, ok: true } })
    await act(async () => jest.advanceTimersByTimeAsync(10 * 60_000))
    expect(screen.getByText(/may not have reached/)).toBeTruthy()
  } finally {
    jest.useRealTimers()
  }
})

test.each(['{"on":true,"tok', 'null', '[]', '""'])('F9: a damaged setting (%s) is Not known, then Off', async (bad) => {
  mockDisk['alerts:v1'] = bad
  const app = restart()
  expect(app.$alerts.get().unread).toBe(true)
  await app.syncAlerts()
  app.declineAlerts()
  expect(asked).toEqual([])
  expect(mockDisk['alerts:v1']).toBe(bad)
  alerts.$alerts.set(app.$alerts.get())
  await render(<SettingsUiAlerts />)
  expect(screen.getByText('Not known')).toBeTruthy()
  await fireEvent.press(screen.getByRole('switch'))
  expect(await screen.findByText('Off')).toBeTruthy()
  expect(asked).toMatchObject([{ body: { token: 'ExponentPushToken[one]' }, method: 'DELETE' }])
  expect(restart().$alerts.get()).toMatchObject({ on: false, token: null })
})
