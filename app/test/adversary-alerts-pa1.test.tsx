/// <reference types="jest" />
// Adversary pass on alerts (push-alerts branch 5ec483f): two ways a real phone ends up stuck or with the server
// and the screen disagreeing. Harness copied from alerts.test.tsx.
import { act, fireEvent, render, screen } from '@testing-library/react-native'

const mockDisk: Record<string, string> = {}
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => mockDisk[k],
    set: (k: string, v: string) => void (mockDisk[k] = v),
  }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({
  useTheme: () => ({ isLight: false, tintColor: '#fff' }),
}))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('heroui-native/card', () => {
  const { Text, View } = require('react-native')
  return { Card: Object.assign(View, { Description: Text, Title: Text }) }
})
const mockRegister = jest.fn()
jest.mock('@/features/brief/push/push-notifications', () => ({
  registerForPushNotifications: (o?: { ask?: boolean }) => mockRegister(o),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
type Call = { body: { token: string }; method: string }
const calls: Call[] = []
// A tiny server: what it holds is what the sender would alert.
const server = new Set<string>()
let lose: (c: Call) => boolean = () => false
global.fetch = jest.fn(async (_url: string, init: { body: string; method: string }) => {
  const call = { body: JSON.parse(init.body), method: init.method }
  calls.push(call)
  if (call.method === 'POST') server.add(call.body.token)
  if (call.method === 'DELETE') server.delete(call.body.token)
  // The server did the work but the answer never reached the phone (a slow or dropped mobile connection).
  if (lose(call)) throw new TypeError('Network request failed')
  return { ok: true, status: 200 }
}) as unknown as typeof fetch

const { $alerts, syncAlerts } = require('@/features/brief/push/alerts')
const { $profile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')
const { AlertsOffer } = require('@/features/brief/ui/alerts-offer')
const { SettingsUiAlerts } = require('@/features/settings/settings-ui-alerts')

const ME = { ...EMPTY_PROFILE, done: true, tokens: ['JUP'], watch: { dev: false, market: true, work: false } }
const OFF = { asked: false, on: false, problem: null, token: null }
const ON = { asked: true, on: true, problem: null, token: 'ExponentPushToken[one]' }

beforeEach(() => {
  calls.length = 0
  server.clear()
  lose = () => false
  mockRegister.mockReset()
  mockRegister.mockResolvedValue({ status: 'granted', token: 'ExponentPushToken[one]' })
  $alerts.set(OFF)
  $profile.set(ME)
})
afterEach(() => jest.useRealTimers())

test('turning alerts on whose answer is lost on the way: the screen says Off, so the server must not hold the phone', async () => {
  lose = (c) => c.method === 'POST'
  await render(<AlertsOffer />)
  await fireEvent.press(screen.getByText('Turn on alerts'))
  expect(await screen.findByText(/could not reach the server/)).toBeTruthy()
  await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
  // Off on the screen (and on disk)...
  expect($alerts.get().on).toBe(false)
  // ...so the phone the server registered must have been removed, or be remembered for removal.
  expect(server.has('ExponentPushToken[one]') && $alerts.get().token === null).toBe(false)
})

test('a start-up update stuck waiting for Expo does not freeze the Off switch for ever', async () => {
  jest.useFakeTimers()
  $alerts.set(ON)
  // The start-up sync asks Expo for the token and Expo never answers (offline, Play services stalled).
  mockRegister.mockImplementation(() => new Promise(() => {}))
  void syncAlerts()
  await render(<SettingsUiAlerts />)
  await fireEvent.press(screen.getByRole('switch'))
  // Two minutes later the user is still waiting and nothing was ever sent to delete the phone.
  await act(async () => void jest.advanceTimersByTime(120_000))
  expect(calls.map((c) => c.method)).toContain('DELETE')
  expect($alerts.get().on).toBe(false)
})
