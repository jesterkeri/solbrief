/// <reference types="jest" />
// Adversary, updates round 1. Harness of adversary-r16-routing.test.tsx, with expo-updates reporting a downloaded
// version. The REAL root layout: the card sits over every tab, the tab bar stays and still navigates, Later hides the
// card for good (across tab changes), and Restart now calls reloadAsync exactly once.
import { act, fireEvent, screen } from '@testing-library/react-native'
import { renderRouter } from 'expo-router/testing-library'
import { Text } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockUpdates = { reloadAsync: jest.fn(async () => undefined) }
// A release build's native constants: jest-expo's stand-in reports a development client (Codex updates r1, 9).
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: async () => ({ isAvailable: false }),
  fetchUpdateAsync: async () => ({ isNew: false }),
  reloadAsync: () => mockUpdates.reloadAsync(),
  // isUpdatePending is true only with a stored update beside it (UpdatesStateMachine DownloadCompleteWithUpdate).
  useUpdates: () => ({ downloadedUpdate: { type: 'new', updateId: 'u2' }, isUpdatePending: true }),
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

const make = () =>
  renderRouter(
    {
      'event/[id]': () => <Text>EVENT</Text>,
      index: () => <Text>HOME</Text>,
      _layout: jest.requireActual('../src/app/_layout').default,
      settings: () => <Text>SETTINGS</Text>,
      wallet: () => <Text>WALLET</Text>,
    },
    { initialUrl: '/' },
  )

beforeEach(() => mockUpdates.reloadAsync.mockClear())

test('the card shows over the tabs, the tab bar still navigates, and Later keeps it hidden on every tab', async () => {
  await make()
  expect(screen.getByText('A new version of Sol Brief is ready')).toBeTruthy()
  expect(screen.getByText('HOME')).toBeTruthy()
  await fireEvent.press(screen.getByRole('tab', { name: 'Settings' }))
  expect(screen.getByText('SETTINGS')).toBeTruthy()
  expect(screen.getByText('A new version of Sol Brief is ready')).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
  await fireEvent.press(screen.getByRole('tab', { name: 'Wallet' }))
  await act(async () => {})
  expect(screen.getByText('WALLET')).toBeTruthy()
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
  expect(screen.getAllByRole('tab')).toHaveLength(3)
  expect(mockUpdates.reloadAsync).not.toHaveBeenCalled()
})

test('Restart now reloads once, and a second press while busy does nothing', async () => {
  await make()
  await fireEvent.press(screen.getByText('Restart now'))
  await fireEvent.press(screen.getByRole('button', { name: 'Restart now' }))
  expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1)
})
