/// <reference types="jest" />
// Adversary pass 3 on alerts (push-alerts f70c665), spec 8: no control is ever stuck. Turning alerts on asks
// Android for the permission through the REAL push-notifications module; when that call never answers (expo's
// requestPermissionsAsync is known not to resolve when the activity was recreated), the one-at-a-time queue
// in alerts.ts waits for it for ever, so the Off switch and every update behind it never run.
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
jest.mock('expo-device', () => ({ isDevice: true }))
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { eas: { projectId: 'p' } } } },
}))
jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  getExpoPushTokenAsync: async () => ({ data: 'ExponentPushToken[one]' }),
  getPermissionsAsync: async () => ({ granted: false }),
  requestPermissionsAsync: () => new Promise(() => {}), // the permission dialog's answer never comes back
  setNotificationChannelAsync: async () => undefined,
  setNotificationHandler: () => undefined,
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const calls: { method: string }[] = []
global.fetch = jest.fn(async (_url: string, init: { method: string }) => {
  calls.push({ method: init.method })
  return { ok: true, status: 200 }
}) as unknown as typeof fetch

const { $alerts } = require('@/features/brief/push/alerts')
const { $profile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')
const { SettingsUiAlerts } = require('@/features/settings/settings-ui-alerts')

test('a permission request that never answers does not freeze the Alerts switch and the queue for ever', async () => {
  jest.useFakeTimers()
  $alerts.set({ asked: false, on: false, problem: null, token: null })
  $profile.set({
    ...EMPTY_PROFILE,
    done: true,
    skills: ['Video'],
    tokens: ['JUP'],
    watch: { dev: false, market: true, work: true },
  })
  await render(<SettingsUiAlerts />)
  await fireEvent.press(screen.getByRole('switch'))
  // Two minutes later the person is still looking at a switch that says Working..., disabled, with no way out.
  await act(async () => void jest.advanceTimersByTime(120_000))
  expect(screen.queryByText('Working...')).toBeNull()
  expect(calls).toEqual([])
})
