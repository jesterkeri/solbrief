/// <reference types="jest" />
// Adversary, updates round 6. Harness of adversary-updates-r1-layout.test.tsx (the REAL root layout). Spec: "the app
// checks again whenever it comes back to the front, at most once every 30 minutes". With the whole app mounted, with
// tab changes and a remount-prone tree around it, one return to the front after 30 minutes asks the update server once,
// and a return 10 minutes later does not ask again. renderRouter installs jest's fake timers, so the clock is moved with
// jest.setSystemTime.
import { act, fireEvent, screen } from '@testing-library/react-native'
import { renderRouter } from 'expo-router/testing-library'
import { AppState, type AppStateStatus, Text } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockUpdates = { check: jest.fn(async () => ({ isAvailable: false })) }
// A release build's native constants: jest-expo's stand-in reports a development client (Codex updates r1, 9).
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: () => mockUpdates.check(),
  fetchUpdateAsync: async () => ({ isNew: false }),
  reloadAsync: async () => undefined,
  useUpdates: () => ({ isUpdatePending: false }),
}))
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: () => {} }),
  clearLastNotificationResponseAsync: () => Promise.resolve(),
  getLastNotificationResponse: () => null,
}))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => {} }) }))
jest.mock('@/features/core/data-access/app-providers', () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/features/brief/push/push-notifications', () => ({}))
jest.mock('@/features/shell/data-access/use-theme', () => ({
  useTheme: () => ({ backgroundColor: '#fff', isDark: false, isLight: true, mutedColor: '#999', tintColor: '#00f' }),
}))
jest.mock('@/features/brief/push/alerts', () => ({ useAlertsSync: () => {} }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)

const { CHECK_EVERY_MS } = require('@/features/shell/data-access/use-app-update')

let handlers: ((s: AppStateStatus) => void)[]
beforeEach(() => {
  mockUpdates.check.mockClear()
  handlers = []
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((e: string, h: (s: AppStateStatus) => void) => {
    if (e === 'change') handlers.push(h)
    return { remove: () => {} }
  }) as typeof AppState.addEventListener)
})
afterEach(() => jest.restoreAllMocks())

const toFront = async () => {
  await act(async () => {
    handlers.forEach((h) => h('background'))
    handlers.forEach((h) => h('active'))
  })
}

test('the whole app asks the update server once per return after 30 minutes, not twice, and not again 10 minutes later', async () => {
  await renderRouter(
    {
      'event/[id]': () => <Text>EVENT</Text>,
      index: () => <Text>HOME</Text>,
      _layout: jest.requireActual('../src/app/_layout').default,
      settings: () => <Text>SETTINGS</Text>,
      wallet: () => <Text>WALLET</Text>,
    },
    { initialUrl: '/' },
  )
  await act(async () => {})
  await fireEvent.press(screen.getByRole('tab', { name: 'Settings' }))
  await act(async () => {})
  jest.setSystemTime(Date.now() + CHECK_EVERY_MS)
  await toFront()
  expect(mockUpdates.check).toHaveBeenCalledTimes(1)
  jest.setSystemTime(Date.now() + 10 * 60_000)
  await toFront()
  expect(mockUpdates.check).toHaveBeenCalledTimes(1)
})
