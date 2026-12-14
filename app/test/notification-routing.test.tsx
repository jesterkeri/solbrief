/// <reference types="jest" />
// The notification tap path through the REAL root layout and event route (expo-router testing
// library). The node --test suites replace the router with a spy, so they could not see the bug where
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
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({ getString: (k: string) => mockDisk.get(k), set: (k: string, v: string) => mockDisk.set(k, v) }),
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
      index: Home,
      wallet: Home,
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
})

test('a tap while the app is open lands on the event card, not home', async () => {
  const s = await make()
  await deliver(tap('abc'))
  expect(await s.findByText('EVENT:abc')).toBeTruthy()
  expect(s.getPathname()).toBe('/event/abc')
})

test('the tap that launched the app lands on the event card', async () => {
  mockState.last = tap('cold')
  const s = await make()
  expect(await s.findByText('EVENT:cold')).toBeTruthy()
  expect(s.getPathname()).toBe('/event/cold')
})

test('the launch tap delivered again by the listener does not act twice', async () => {
  const launch = tap('dup')
  mockState.last = launch
  const s = await make()
  await s.findByText('EVENT:dup')
  await testRouter.navigate('/')
  await deliver(launch)
  expect(s.getPathname()).toBe('/')
})

test('the tab bar shows Brief, Wallet and Settings only, and still works after the card', async () => {
  const s = await make()
  expect(s.getByText('Brief')).toBeTruthy()
  expect(s.getByText('Wallet')).toBeTruthy()
  expect(s.getByText('Settings')).toBeTruthy()
  expect(s.queryByText('Event')).toBeNull()
  expect(s.queryByText('Tools')).toBeNull()
  await deliver(tap('abc'))
  await s.findByText('EVENT:abc')
  await testRouter.navigate('/settings')
  expect(await s.findByText('SETTINGS')).toBeTruthy()
})

test('a later push for the same event reopens the card after the user left it', async () => {
  const s = await make()
  await deliver(tap('abc'))
  await s.findByText('EVENT:abc')
  await testRouter.navigate('/settings')
  await s.findByText('SETTINGS')
  await deliver(tap('abc'))
  expect(s.getPathname()).toBe('/event/abc')
})

const hostile: unknown[] = [
  undefined,
  null,
  '',
  ' ',
  'a/b',
  '../settings',
  '..',
  'a b',
  'x'.repeat(65),
  'é',
  '%2e',
  'a?b=1',
  'a#b',
  123,
  true,
  {},
  [],
  ['abc'],
  'abc\n',
]
test.each(hostile.map((value, i): [number, unknown] => [i, value]))(
  'hostile eventId #%s never navigates and shows one alert',
  async (_i: number, value: unknown) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    const s = await make()
    await deliver(tap(value))
    expect(s.getPathname()).toBe('/')
    expect(alert).toHaveBeenCalledTimes(1)
    alert.mockRestore()
  },
)
