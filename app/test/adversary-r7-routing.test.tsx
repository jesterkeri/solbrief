/// <reference types="jest" />
// Adversary round 7 (kept as regressions). Same harness as notification-routing.test.tsx.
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
})

test('tap for B while viewing card A shows B', async () => {
  const s = await make()
  await deliver(tap('A'))
  await s.findByText('EVENT:A')
  await deliver(tap('B'))
  expect(await s.findByText('EVENT:B')).toBeTruthy()
  expect(s.getPathname()).toBe('/event/B')
  await deliver(tap('A'))
  expect(await s.findByText('EVENT:A')).toBeTruthy()
})

test('tap for the same event while viewing it, new push id, stays on it', async () => {
  const s = await make()
  await deliver(tap('A'))
  await s.findByText('EVENT:A')
  await deliver(tap('A'))
  expect(s.getPathname()).toBe('/event/A')
})

test('storage write failure: same delivery twice still acts once', async () => {
  const s = await make()
  const spy = jest.spyOn(mockDisk, 'set').mockImplementation(() => {
    throw new Error('disk full')
  })
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  const r = tap('dupfail')
  await deliver(r)
  await s.findByText('EVENT:dupfail')
  spy.mockRestore()
  await testRouter.navigate('/settings')
  await s.findByText('SETTINGS')
  await deliver(r)
  warn.mockRestore()
  expect(s.getPathname()).toBe('/settings')
})

test('response with no notification object does not throw', async () => {
  const s = await make()
  await expect(deliver({ actionIdentifier: 'x' })).resolves.not.toThrow()
  expect(s.getPathname()).toBe('/')
})
