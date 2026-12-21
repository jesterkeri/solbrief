/// <reference types="jest" />
// Trending tap adversary r1. REAL root layout, real token route and real Discover screen (expo-router testing library);
// only the token checker body is replaced by a probe that prints the `start` address it was given.
// Spec 2 and 4: a tap opens the checker on that row's base token; later opening it with no address starts empty; Back
// returns to Discover.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent } from '@testing-library/react-native'
import { renderRouter, testRouter } from 'expo-router/testing-library'
import { router } from 'expo-router'
import { Text } from 'react-native'

jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: () => undefined }),
  clearLastNotificationResponseAsync: () => Promise.resolve(),
  getLastNotificationResponse: () => null,
}))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('@/features/core/data-access/app-providers', () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/features/brief/push/push-notifications', () => ({}))
jest.mock('@/features/shell/data-access/use-theme', () => ({
  useTheme: () => ({ backgroundColor: '#fff', isDark: false, isLight: true, mutedColor: '#999', tintColor: '#00f' }),
}))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/token/token-feature-check', () => ({
  TokenFeatureCheck: ({ start }: { start?: string }) => {
    const { Text: T } = jest.requireActual('react-native')
    return <T>START:{String(start)}</T>
  },
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const A = 'EWiVNxCqNatzV2paBHyfKUwGLnk7WKs9uZTA5jkTpump'
const B = 'So11111111111111111111111111111111111111112'
const pool = (name: string, token: string) => ({
  attributes: {
    address: `addr-${name}`,
    base_token_price_usd: '1',
    name,
    price_change_percentage: { h24: '3.1' },
    reserve_in_usd: '250000',
    volume_usd: { h24: '1200000' },
  },
  id: `solana_addr-${name}`,
  relationships: { base_token: { data: { id: `solana_${token}`, type: 'token' } } },
})

const Home = () => <Text>HOME</Text>

async function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const trending = { data: [pool('AAA / SOL', A), pool('BBB / SOL', B)] }
  global.fetch = jest.fn(async (url: string) => ({
    json: async () =>
      url.includes('/trending')
        ? trending
        : url.includes('/discover')
          ? { jobs: [], now: '2026-12-18T12:00:00.000Z', opportunities: [], sdk: [] }
          : [],
    ok: true,
    status: 200,
  })) as unknown as typeof fetch
  const Discover = jest.requireActual('../src/app/discover').default
  const s = await renderRouter(
    {
      index: Home,
      _layout: jest.requireActual('../src/app/_layout').default,
      discover: () => (
        <QueryClientProvider client={qc}>
          <Discover />
        </QueryClientProvider>
      ),
      settings: Home,
      token: jest.requireActual('../src/app/token').default,
      wallet: Home,
    },
    { initialUrl: '/' },
  )
  await testRouter.navigate('/discover')
  return s
}

test('a trending tap opens the checker on the base token; Back returns to Discover; a later plain open starts empty', async () => {
  const s = await setup()
  await fireEvent.press(await s.findByText('AAA / SOL'))
  await s.findByText(`START:${A}`)
  await act(async () => (router.canGoBack() ? router.back() : router.navigate('/')))
  expect(s.getPathname()).toBe('/discover')
  // the Brief's "check a token" button
  await act(async () => router.navigate('/token'))
  expect(await s.findByText('START:undefined')).toBeTruthy()
})

test('after a tap on one row, a tap on another row opens the other token', async () => {
  const s = await setup()
  await fireEvent.press(await s.findByText('AAA / SOL'))
  await s.findByText(`START:${A}`)
  await act(async () => router.back())
  await fireEvent.press(await s.findByText('BBB / SOL'))
  expect(await s.findByText(`START:${B}`)).toBeTruthy()
})

test('tap, go to Discover by navigate (not back), tap the same row again still opens it', async () => {
  const s = await setup()
  await fireEvent.press(await s.findByText('AAA / SOL'))
  await s.findByText(`START:${A}`)
  await act(async () => router.navigate('/discover'))
  await fireEvent.press(await s.findByText('AAA / SOL'))
  expect(await s.findByText(`START:${A}`)).toBeTruthy()
})
