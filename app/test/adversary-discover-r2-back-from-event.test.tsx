/// <reference types="jest" />
// Discover adversary r2. Same harness as adversary-r16-routing.test.tsx: the REAL root layout and event route.
// A tap on a Discover row opens the event page ("Opportunities, jobs and releases open their existing event page").
// The event page's back button calls router.back() when it can; the person who came from Discover must land on
// Discover again, not on another tab.
import { act } from '@testing-library/react-native'
import { renderRouter, testRouter } from 'expo-router/testing-library'
import { router } from 'expo-router'
import { Text } from 'react-native'

jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: () => undefined }),
  clearLastNotificationResponseAsync: () => Promise.resolve(),
  getLastNotificationResponse: () => null,
}))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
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
const Discover = () => <Text>DISCOVER</Text>

test('back from an event opened on the Discover tab returns to Discover, as the event page does', async () => {
  const s = await renderRouter(
    {
      index: Home,
      _layout: jest.requireActual('../src/app/_layout').default,
      discover: Discover,
      settings: Home,
      wallet: Home,
      'event/[id]': jest.requireActual('../src/app/event/[id]').default,
    },
    { initialUrl: '/' },
  )
  await testRouter.navigate('/discover')
  await s.findByText('DISCOVER')
  // what a Discover row does (brief-feature-discover.tsx openEvent)
  await act(async () => router.navigate({ params: { id: 'abc' }, pathname: '/event/[id]' }))
  await s.findByText('EVENT:abc')
  // what the event page's back button does (brief-feature-event.tsx goBack)
  await act(async () => (router.canGoBack() ? router.back() : router.navigate('/')))
  expect(s.getPathname()).toBe('/discover')
})
