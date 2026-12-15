/// <reference types="jest" />
// A request that reached the server but whose answer never reached the phone (a timeout after the write, a
// dropped connection) must not leave a registration the app has no way to delete. Spec: "Turning off deletes
// the phone's registration from the server" and "Turning on sends the Expo push token and the answers".
import { act } from '@testing-library/react-native'

const mockDisk: Record<string, string> = {}
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => mockDisk[k],
    set: (k: string, v: string) => void (mockDisk[k] = v),
  }),
}))
const mockRegister = jest.fn()
jest.mock('@/features/brief/push/push-notifications', () => ({
  registerForPushNotifications: (o?: { ask?: boolean }) => mockRegister(o),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
type Call = { body: { token: string }; method: string }
// What the server holds: a POST that "reached the server" registers the token even when the reply is lost.
const server = new Set<string>()
let networkUp = true
let replyLost = false
global.fetch = jest.fn(async (_url: string, init: { body: string; method: string }) => {
  const call: Call = { body: JSON.parse(init.body), method: init.method }
  if (!networkUp) throw new TypeError('Network request failed')
  if (call.method === 'POST') server.add(call.body.token)
  if (call.method === 'DELETE') server.delete(call.body.token)
  if (replyLost && call.method === 'POST') throw new TypeError('Network request failed') // reply never arrived
  return { ok: true, status: 200 }
}) as unknown as typeof fetch

const { $alerts, syncAlerts, turnOffAlerts, turnOnAlerts } = require('@/features/brief/push/alerts')
const { $profile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')

const ME = { ...EMPTY_PROFILE, done: true, tokens: ['JUP'], watch: { dev: false, market: true, work: false } }

beforeEach(() => {
  server.clear()
  networkUp = true
  replyLost = false
  mockRegister.mockReset()
  mockRegister.mockResolvedValue({ status: 'granted', token: 'ExponentPushToken[one]' })
  $alerts.set({ asked: false, on: false, problem: null, token: null })
  $profile.set(ME)
})

test('a turn on whose reply was lost leaves nothing on the server once the user has turned alerts off', async () => {
  replyLost = true
  const said = await act(async () => turnOnAlerts(ME))
  // The app told the user alerts are not on.
  expect(said).toMatch(/could not reach the server/)
  expect($alerts.get().on).toBe(false)
  // But the server did register the phone. The user then does the one thing the app offers: turn alerts off.
  replyLost = false
  await act(async () => void (await turnOffAlerts()))
  expect($alerts.get().on).toBe(false)
  // Off must mean this phone is no longer registered on the server.
  expect([...server]).toEqual([])
})

test('a replaced token whose old registration could not be deleted is deleted once the user turns alerts off', async () => {
  $alerts.set({ asked: true, on: true, problem: null, token: 'ExponentPushToken[one]' })
  server.add('ExponentPushToken[one]')
  mockRegister.mockResolvedValue({ status: 'granted', token: 'ExponentPushToken[two]' })
  // The new token registers, then the network drops before the delete of the old one.
  const f = global.fetch as unknown as jest.Mock
  const real = f.getMockImplementation()!
  f.mockImplementation(async (url: string, init: { body: string; method: string }) => {
    if (init.method === 'DELETE') throw new TypeError('Network request failed')
    return real(url, init)
  })
  await act(async () => syncAlerts())
  f.mockImplementation(real)
  await act(async () => void (await turnOffAlerts()))
  expect($alerts.get().on).toBe(false)
  expect([...server]).toEqual([])
})
