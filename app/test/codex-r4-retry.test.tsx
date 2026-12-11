/// <reference types="jest" />
// Codex day1 r4 finding 2, through the REAL root layout and event route (expo-router testing
// library): a tap held back or failed is retried by the alert's Try again button. The node --test suites replace the router with a spy, so they could not see the bug where
// a hidden tab (href: null) was sent back to home right after navigating to the event card.
// Mocked: native notifications, MMKV, app providers, theme, icons, and the card body (it needs a wallet).
// Not covered: Android lifecycle (Recents, process death); that needs a release build on a device.
import { act } from '@testing-library/react-native'
import { renderRouter, testRouter } from 'expo-router/testing-library'
import { Alert, Text } from 'react-native'

const mockState: { last: unknown; listeners: ((response: unknown) => void)[] } = { last: null, listeners: [] }
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: (listener: (response: unknown) => void) => {
    mockState.listeners.push(listener)
    return { remove: () => mockState.listeners.splice(mockState.listeners.indexOf(listener), 1) }
  },
  clearLastNotificationResponseAsync: () => Promise.resolve(),
  getLastNotificationResponse: () => mockState.last,
}))
const mockDisk = new Map<string, string>()
const mockStorage = { failReads: false }
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => {
      if (mockStorage.failReads) throw new Error('read failed')
      return mockDisk.get(k)
    },
    set: (k: string, v: string) => mockDisk.set(k, v),
  }),
}))
jest.mock('@/features/core/data-access/app-providers', () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/features/brief/push/push-notifications', () => ({}))
jest.mock('@/features/shell/data-access/use-theme', () => ({
  useTheme: () => ({ backgroundColor: '#fff', isDark: false, mutedColor: '#999', tintColor: '#00f' }),
}))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/brief-feature-event', () => ({
  BriefFeatureEvent: ({ eventId }: { eventId?: string }) => {
    const { Text: T } = jest.requireActual('react-native')
    return <T>EVENT:{String(eventId)}</T>
  },
}))

const Home = () => <Text>HOME</Text>
const Settings = () => <Text>SETTINGS</Text>

let sends = 0
const tap = (eventId: unknown, pushId = `p-${++sends}`) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { date: 1765000000000, request: { content: { data: { eventId, pushId } }, identifier: 'tag-1' } },
})
const deliver = (response: unknown) =>
  act(async () => {
    mockState.listeners[0](response)
  })
const make = () =>
  renderRouter(
    {
      '(wallet)/index': Home,
      _layout: jest.requireActual('../src/app/_layout').default,
      'event/[id]': jest.requireActual('../src/app/event/[id]').default,
      settings: Settings,
    },
    { initialUrl: '/' },
  )

beforeEach(() => {
  mockState.last = null
  mockState.listeners.length = 0
  mockDisk.clear()
  mockStorage.failReads = false
})

type Button = { onPress?: () => void; text?: string }
const tryAgain = (alert: jest.SpyInstance) => {
  const buttons = alert.mock.calls.at(-1)?.[2] as Button[] | undefined
  const retry = buttons?.find((b) => b.text === 'Try again')
  expect(retry?.onPress).toBeDefined()
  return act(async () => retry?.onPress?.())
}

test('a launch tap held back by an unreadable record opens the card when the user presses Try again', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  mockStorage.failReads = true
  mockState.last = tap('held')
  const s = await make()
  expect(alert).toHaveBeenCalledWith('Could not open the event', expect.any(String), expect.any(Array))
  expect(s.getPathname()).toBe('/')
  mockStorage.failReads = false
  await tryAgain(alert)
  expect(await s.findByText('EVENT:held')).toBeTruthy()
  expect(s.getPathname()).toBe('/event/held')
  alert.mockRestore()
})

test('nothing retries on its own: without Try again the held tap stays unopened', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  mockStorage.failReads = true
  mockState.last = tap('waits')
  const s = await make()
  mockStorage.failReads = false
  await testRouter.navigate('/settings')
  await testRouter.navigate('/')
  expect(s.queryByText('EVENT:waits')).toBeNull()
  await tryAgain(alert)
  expect(await s.findByText('EVENT:waits')).toBeTruthy()
  alert.mockRestore()
})
