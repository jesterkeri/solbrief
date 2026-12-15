/// <reference types="jest" />
// Codex push alerts r2, F1, F3, F4, F5 and F8 on the phone: requests are numbered across restarts, a wish to turn
// off that could not be saved is said at once and settled after a restart, a setting that could not be read is not
// Off, and a refused alert is said in Settings.
import { fireEvent, render, screen } from '@testing-library/react-native'

const mockDisk: Record<string, string> = {}
let mockDiskFull = false
let mockUnreadable = false
jest.mock('react-native-mmkv', () => ({
  createMMKV: ({ id }: { id: string }) => ({
    getString: (k: string) => {
      if (mockUnreadable && id === 'solbrief-alerts') throw new Error('read failed')
      return mockDisk[k]
    },
    set: (k: string, v: string) => {
      if (mockDiskFull) throw new Error('Failed to set value')
      mockDisk[k] = v
    },
  }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false, tintColor: '#fff' }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('heroui-native/card', () => {
  const { Text, View } = require('react-native')
  return { Card: Object.assign(View, { Description: Text, Title: Text }) }
})
const ONE = 'ExponentPushToken[one]'
jest.mock('@/features/brief/push/push-notifications', () => ({
  registerForPushNotifications: async () => ({ status: 'granted', token: 'ExponentPushToken[one]' }),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
// The backend's rule (backend/src/devices.ts): a request is applied only if its number is the highest yet.
const server = { last: 0, phones: new Set<string>() }
const sent: string[] = []
let online = true
let sending = false
let lastAlertFailed = false
global.fetch = jest.fn(
  async (_url: string, init: { body: string; headers: Record<string, string>; method: string }) => {
    const change = Number(init.headers['x-change'])
    sent.push(`${init.method} ${change}`)
    if (!online) throw new TypeError('Network request failed')
    const reply = (status: number, body: object) => ({ json: async () => body, ok: status < 300, status })
    const { token } = JSON.parse(init.body)
    if (change <= server.last) return reply(409, { after: server.last, registered: server.phones.has(token) })
    server.last = change
    if (init.method === 'POST') server.phones.add(token)
    else server.phones.delete(token)
    return init.method === 'DELETE' && sending ? reply(202, { sending }) : reply(200, { lastAlertFailed, ok: true })
  },
) as unknown as typeof fetch

const { EMPTY_PROFILE } = require('@/features/brief/data/profile')
const ME = { ...EMPTY_PROFILE, done: true, tokens: ['JUP'], watch: { dev: false, market: true, work: false } }
mockDisk['profile:v1'] = JSON.stringify(ME)
const start = () => {
  let app: Record<string, any> = {}
  jest.isolateModules(() => {
    app = require('@/features/brief/push/alerts')
  })
  return app
}
const live = require('@/features/brief/push/alerts')
const { SettingsUiAlerts } = require('@/features/settings/settings-ui-alerts')

beforeEach(() => {
  Object.assign(server, { last: 0, phones: new Set() })
  sent.length = 0
  online = true
  sending = lastAlertFailed = mockDiskFull = mockUnreadable = false
  delete mockDisk['alerts:v1']
  live.$alerts.set({ asked: false, on: false, problem: null, token: null })
})

test('F5: every request has a higher number than the one before, also after a restart', async () => {
  await live.turnOnAlerts(ME)
  await live.syncAlerts()
  const restarted = start()
  await restarted.turnOffAlerts()
  expect(sent).toEqual(['POST 1', 'POST 2', 'DELETE 3'])
})

test('F1: a reinstalled app, with its count gone, goes on from the number the server has', async () => {
  server.last = 40
  expect(await live.turnOnAlerts(ME)).toBeNull()
  expect(sent).toEqual(['POST 1', 'POST 41'])
  expect(live.$alerts.get().on).toBe(true)
})

test('F3: a turn off that could be neither sent nor saved says so at once', async () => {
  await live.turnOnAlerts(ME)
  mockDiskFull = true
  online = false
  expect(await live.turnOffAlerts()).toMatch(/could not reach.*could not save that you want alerts off/)
})

test('F3: a removal the server made but the phone could not save is not undone after a restart', async () => {
  await live.turnOnAlerts(ME)
  mockDiskFull = true
  expect(await live.turnOffAlerts()).toMatch(/could not save that/)
  mockDiskFull = false
  const restarted = start()
  expect(restarted.$alerts.get().on).toBe(true)
  await restarted.syncAlerts()
  expect([...server.phones]).toEqual([])
  expect(restarted.$alerts.get()).toMatchObject({ on: false, stale: [], token: null })
  expect(start().$alerts.get().on).toBe(false)
})

test('F4: a setting that could not be read is not shown as Off, is not written over, and is read again', async () => {
  await live.turnOnAlerts(ME)
  const saved = mockDisk['alerts:v1']
  mockUnreadable = true
  const restarted = start()
  expect(restarted.$alerts.get()).toMatchObject({ unread: true })
  restarted.declineAlerts()
  expect(await restarted.turnOnAlerts(ME)).toMatch(/could not read/)
  expect(mockDisk['alerts:v1']).toBe(saved)

  live.$alerts.set(restarted.$alerts.get())
  await render(<SettingsUiAlerts />)
  expect(screen.queryByText('Off')).toBeNull()
  expect(screen.getByText('Not known')).toBeTruthy()
  await fireEvent.press(screen.getByRole('switch'))
  expect(await screen.findByText(/could not read the alert setting/)).toBeTruthy()
  mockUnreadable = false
  await fireEvent.press(screen.getByRole('switch'))
  expect(await screen.findByText('On')).toBeTruthy()
  expect([...server.phones]).toEqual([ONE])
})

test('F2: while an alert is being sent, the phone does not say Off', async () => {
  await live.turnOnAlerts(ME)
  sending = true
  expect(await live.turnOffAlerts()).toMatch(/being sent right now/)
  expect(live.removalPending(live.$alerts.get())).toBe(true)
  sending = false
  expect(await live.turnOffAlerts()).toBeNull()
  expect(live.$alerts.get().on).toBe(false)
})

test('F8: an alert Expo refused is said in Settings, until one gets through', async () => {
  await live.turnOnAlerts(ME)
  lastAlertFailed = true
  await live.syncAlerts()
  await render(<SettingsUiAlerts />)
  expect(screen.getByText('On')).toBeTruthy()
  expect(screen.getByText(/last alert may not have reached this phone/)).toBeTruthy()
  lastAlertFailed = false
  await fireEvent.press(screen.getByText('Try again'))
  expect(await screen.findByText('On')).toBeTruthy()
  expect(screen.queryByText(/may not have reached/)).toBeNull()
})
