/// <reference types="jest" />
// Trending tap adversary r1c. The REAL root layout, Discover tab, token route and token checker under the real
// expo-router tab router (same harness as adversary-discover-r2-back-from-event.test.tsx). Only the network is faked.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, screen } from '@testing-library/react-native'
import { renderRouter, testRouter } from 'expo-router/testing-library'
import { router } from 'expo-router'
import { Text } from 'react-native'

jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: () => undefined }),
  clearLastNotificationResponseAsync: () => Promise.resolve(),
  getLastNotificationResponse: () => null,
}))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))
jest.mock('@/features/core/data-access/app-providers', () => {
  const { QueryClient: QC, QueryClientProvider: QP } = jest.requireActual('@tanstack/react-query')
  const client = new QC({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  return { AppProviders: ({ children }: { children: React.ReactNode }) => <QP client={client}>{children}</QP> }
})
jest.mock('@/features/brief/push/push-notifications', () => ({}))
jest.mock('@/features/shell/data-access/use-theme', () => ({
  useTheme: () => ({ backgroundColor: '#fff', isDark: false, isLight: true, mutedColor: '#999', tintColor: '#00f' }),
}))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const A = 'EWiVNxCqNatzV2paBHyfKUwGLnk7WKs9uZTA5jkTpump'
const B = 'So11111111111111111111111111111111111111112'
const Z = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const pool = (name: string, base: string) => ({
  attributes: {
    address: `addr-${name}`,
    base_token_price_usd: '0.0421',
    name,
    price_change_percentage: { h24: '3.1' },
    reserve_in_usd: '250000',
    volume_usd: { h24: '1200000' },
  },
  id: `solana_addr-${name}`,
  relationships: { base_token: { data: { id: `solana_${base}`, type: 'token' } } },
})

beforeEach(() => {
  const trending = { data: [pool('AAA / SOL', A), pool('BBB / SOL', B)] }
  global.fetch = jest.fn(async (url: string) => {
    const ok = url.includes('/trending') || url.includes('/discover')
    const body = url.includes('/trending')
      ? trending
      : url.includes('/discover')
        ? { jobs: [], now: '2026-12-18T12:00:00.000Z', opportunities: [], sdk: [] }
        : { error: 'not found' }
    return { json: async () => body, ok, status: ok ? 200 : 404 }
  }) as unknown as typeof fetch
})

const Home = () => <Text>HOME</Text>
const make = () =>
  renderRouter(
    {
      index: Home,
      _layout: jest.requireActual('../src/app/_layout').default,
      discover: jest.requireActual('../src/app/discover').default,
      settings: Home,
      token: jest.requireActual('../src/app/token').default,
      wallet: Home,
    },
    { initialUrl: '/' },
  )
const input = () => screen.getByLabelText('Token name, symbol or address')

test('Discover -> A -> Back -> B shows B, Back returns to Discover, then a bare /token starts empty', async () => {
  await make()
  await testRouter.navigate('/discover')
  await fireEvent.press(await screen.findByText('AAA / SOL'))
  expect(input().props.value).toBe(A)
  await act(async () => (router.canGoBack() ? router.back() : router.navigate('/')))
  expect(screen.queryByText('AAA / SOL')).toBeTruthy()
  await fireEvent.press(await screen.findByText('BBB / SOL'))
  expect(input().props.value).toBe(B)
  await act(async () => router.back())
  await act(async () => router.navigate('/token'))
  expect(input().props.value).toBe('')
})

test('a token searched inside the checker is not what the same Trending row shows on its next tap', async () => {
  await make()
  await testRouter.navigate('/discover')
  await fireEvent.press(await screen.findByText('AAA / SOL'))
  expect(input().props.value).toBe(A)
  // the person checks another token from inside the checker
  await fireEvent.changeText(input(), Z)
  await fireEvent.press(screen.getByText('Check'))
  await act(async () => router.back())
  await fireEvent.press(await screen.findByText('AAA / SOL'))
  expect(input().props.value).toBe(A)
})

test('a bare /token after a token searched by hand starts empty', async () => {
  await make()
  await testRouter.navigate('/token')
  await fireEvent.changeText(input(), Z)
  await fireEvent.press(screen.getByText('Check'))
  await act(async () => router.navigate('/'))
  await act(async () => router.navigate('/token'))
  expect(input().props.value).toBe('')
})
