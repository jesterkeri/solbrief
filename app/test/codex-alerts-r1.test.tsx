/// <reference types="jest" />
// Codex push alerts r1, F1, F2 and F4: the app never says Off while the server may hold this phone, a wish to
// turn off is never undone by an update, and a phone is never registered without what is needed to remove it.
import { act, fireEvent, render, screen } from '@testing-library/react-native'

const mockDisk: Record<string, string> = {}
let mockDiskFull: (value: string) => boolean = () => false
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => mockDisk[k],
    set: (k: string, v: string) => {
      if (mockDiskFull(v)) throw new Error('Failed to set value')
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
const server = new Set<string>()
const methods: string[] = []
let network: 'up' | 'down' | 'replies lost' = 'up'
global.fetch = jest.fn(async (_url: string, init: { body: string; method: string }) => {
  methods.push(init.method)
  if (network === 'down') throw new TypeError('Network request failed')
  const { token } = JSON.parse(init.body)
  if (init.method === 'POST') server.add(token)
  else server.delete(token)
  // The answer to the registration never arrives, and the connection is gone after it.
  if (network === 'replies lost') {
    network = 'down'
    throw new TypeError('Network request failed')
  }
  return { ok: true, status: 200 }
}) as unknown as typeof fetch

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
const { $profile } = require('@/features/brief/data/profile-store')
const { AlertsOffer } = require('@/features/brief/ui/alerts-offer')
const { SettingsUiAlerts } = require('@/features/settings/settings-ui-alerts')

beforeEach(() => {
  server.clear()
  methods.length = 0
  network = 'up'
  mockDiskFull = () => false
  delete mockDisk['alerts:v1']
  live.$alerts.set({ asked: false, on: false, problem: null, token: null })
  $profile.set(ME)
})

test('F1: a turn on that failed half way is not shown as Off, and Settings can finish the removal', async () => {
  network = 'replies lost'
  const offer = await render(<AlertsOffer />)
  await fireEvent.press(screen.getByText('Turn on alerts'))
  expect(await screen.findByText(/Our server may still have this phone/)).toBeTruthy()
  expect(screen.queryByText('Alerts are not on')).toBeNull()
  expect(server.has(ONE)).toBe(true)
  await offer.unmount()

  await render(<SettingsUiAlerts />)
  expect(screen.queryByText('Off')).toBeNull()
  expect(screen.getByText('Not off yet')).toBeTruthy()
  network = 'up'
  await fireEvent.press(screen.getByRole('switch'))
  expect(await screen.findByText('Off')).toBeTruthy()
  expect([...server]).toEqual([])
})

test('F2: a turn off that failed is finished by the next sync, also after a restart, and never undone', async () => {
  await live.turnOnAlerts(ME)
  network = 'down'
  expect(await live.turnOffAlerts()).toMatch(/could not reach/)
  // Leaving the screen does not hide it.
  await render(<SettingsUiAlerts />)
  expect(screen.getByText(/has not confirmed that it removed this phone/)).toBeTruthy()

  methods.length = 0
  network = 'up'
  const restarted = start()
  await restarted.syncAlerts()
  expect(methods).toEqual(['DELETE'])
  expect([...server]).toEqual([])
  expect(restarted.$alerts.get()).toMatchObject({ leaving: false, on: false, stale: [], token: null })

  await act(async () => live.syncAlerts())
  expect(methods).toEqual(['DELETE', 'DELETE'])
  expect(screen.getByText('Off')).toBeTruthy()
})

test('F4: nothing is sent when the phone cannot save what it needs to turn alerts off again', async () => {
  mockDiskFull = () => true
  expect(await live.turnOnAlerts(ME)).toMatch(/could not save/)
  expect(methods).toEqual([])
  expect(live.$alerts.get()).toMatchObject({ on: false, stale: [] })
})

test('F4: when only the result cannot be saved, the phone is removed again and a restart still knows it', async () => {
  mockDiskFull = (v) => JSON.parse(v).on === true
  network = 'up'
  expect(await live.turnOnAlerts(ME)).toMatch(/could not save/)
  expect([...server]).toEqual([])
  expect(live.$alerts.get()).toMatchObject({ on: false, token: null })

  // The same, with the removal failing too.
  global.fetch = Object.assign(
    jest.fn(async (_u: string, init: { method: string }) => {
      if (init.method === 'DELETE') throw new TypeError('Network request failed')
      return { ok: true, status: 200 }
    }),
  ) as unknown as typeof fetch
  await live.turnOnAlerts(ME)
  const restarted = start()
  expect(restarted.$alerts.get()).toMatchObject({ on: false, stale: [ONE] })
  expect(restarted.removalPending(restarted.$alerts.get())).toBe(true)
})
