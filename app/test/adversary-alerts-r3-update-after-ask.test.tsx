/// <reference types="jest" />
// Adversary pass 3 on alerts (push-alerts f70c665), spec 3: once a person asks to turn alerts off, no automatic
// update registers the phone again. An update already waiting for the push token when Off is tapped still sends
// its POST afterwards (alerts.ts syncAlerts reads `leaving` only when it is called, not when it runs).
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
const calls: { body: { token: string }; method: string }[] = []
let deleteFails = false
global.fetch = jest.fn(async (_url: string, init: { body: string; method: string }) => {
  calls.push({ body: JSON.parse(init.body), method: init.method })
  if (deleteFails && init.method === 'DELETE') throw new TypeError('Network request failed')
  return { ok: true, status: 200 }
}) as unknown as typeof fetch

const { $alerts, syncAlerts } = require('@/features/brief/push/alerts')
const { $profile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')
const { SettingsUiAlerts } = require('@/features/settings/settings-ui-alerts')

test('an update waiting for the push token when Off is tapped does not register the phone after the wish', async () => {
  $alerts.set({ asked: true, on: true, problem: null, token: 'ExponentPushToken[one]' })
  $profile.set({
    ...EMPTY_PROFILE,
    done: true,
    skills: ['Video'],
    tokens: ['JUP'],
    watch: { dev: false, market: true, work: true },
  })
  let giveToken!: (v: unknown) => void
  mockRegister.mockImplementation(() => new Promise((r) => (giveToken = r)))
  void syncAlerts() // started on a profile change, waiting for Expo's token
  await render(<SettingsUiAlerts />)
  await fireEvent.press(screen.getByRole('switch')) // the person asks to turn alerts off; the connection then fails for the removal
  deleteFails = true
  await act(async () => giveToken({ status: 'granted', token: 'ExponentPushToken[two]' }))
  await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
  expect(calls.filter((c) => c.method === 'POST')).toEqual([])
})
