/// <reference types="jest" />
// The followed tokens' live CoinGecko prices on the feed: real numbers with the linked credit beside them, or
// a clear message; never on Demo replay, and never for someone who follows no tokens.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
const mockOpenURL = jest.fn(async (_url: string) => true)
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpenURL(url) }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const quiet = { ...require('./fixtures/brief-replay-quiet.json'), items: [], push: null, sample: false }
// The backend's answer on 15 Dec 2026, 10:34 UTC (/coingecko/price).
const PRICES = {
  bonk: { last_updated_at: 1797330884, usd: 0.00000179, usd_24h_change: -4.218657999073548 },
  'jupiter-exchange-solana': { last_updated_at: 1797330884, usd: 0.182159, usd_24h_change: -9.089017334283355 },
  solana: { last_updated_at: 1797330901, usd: 55.59, usd_24h_change: -2.884337305191506 },
}
let prices: { body: unknown; status: number }
const urls: string[] = []
global.fetch = jest.fn(async (url: string) => {
  urls.push(url)
  const r = url.includes('/coingecko/price') ? prices : { body: quiet, status: 200 }
  return { json: async () => r.body, ok: r.status === 200, status: r.status }
}) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE, REPLAY_PERSONAS } = require('@/features/brief/data/profile')

const me = { ...EMPTY_PROFILE, done: true, tokens: ['JUP', 'BONK'], watch: { dev: false, market: true, work: false } }
let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  urls.length = 0
  prices = { body: PRICES, status: 200 }
  $profile.set(me)
  $replay.set(null)
})
afterEach(() => qc.clear())
const asked = () => urls.filter((u) => u.includes('/coingecko/'))

test('shows each followed token with its price, 24 h move, time and the linked credit', async () => {
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$0.18')).toBeTruthy()
  expect(screen.getByText('−9.1% in 24 h')).toBeTruthy()
  expect(screen.getByText('$0.0000018')).toBeTruthy()
  expect(screen.getByText('Prices at 10:34 UTC, 15 Dec')).toBeTruthy()
  expect(screen.queryByText('SOL')).toBeNull()
  await fireEvent.press(screen.getByText('Powered by CoinGecko API'))
  expect(mockOpenURL).toHaveBeenCalledWith('https://www.coingecko.com/en/api/')
})

test('the request names every token, not the ones this person follows', async () => {
  await render(wrap(<BriefFeatureFeed />))
  await screen.findByText('$0.18')
  expect(asked()).toHaveLength(1)
  expect(asked()[0]).toContain('seeker')
  expect(asked()[0]).toContain('solana')
})

test('a token CoinGecko has no price for says so', async () => {
  prices.body = { ...PRICES, bonk: { usd: null, usd_24h_change: null } }
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('No price right now')).toBeTruthy()
  expect(screen.getByText('$0.18')).toBeTruthy()
  expect(screen.getByText('Prices at 10:34 UTC, 15 Dec')).toBeTruthy()
})

test('when prices fail the brief still shows, with a message and Try again', async () => {
  prices = { body: { error: 'upstream unavailable' }, status: 502 }
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('We could not load the prices.')).toBeTruthy()
  expect(await screen.findByText('Nothing needed you today')).toBeTruthy()
  expect(screen.queryByText('Powered by CoinGecko API')).toBeNull()
  prices = { body: PRICES, status: 200 }
  await fireEvent.press(screen.getByText('Try again'))
  expect(await screen.findByText('$0.18')).toBeTruthy()
  await waitFor(() => expect(screen.queryByText('We could not load the prices.')).toBeNull())
})

test.each([
  ['Demo replay', () => $replay.set(REPLAY_PERSONAS[0])],
  [
    'someone who does not watch tokens',
    () => $profile.set({ ...me, watch: { dev: true, market: false, work: false } }),
  ],
])('no prices are asked for or shown for %s', async (_, setup) => {
  setup()
  await render(wrap(<BriefFeatureFeed />))
  await waitFor(() => expect(urls.length).toBeGreaterThan(0))
  await act(async () => void (await new Promise((r) => setTimeout(r, 30))))
  expect(asked()).toEqual([])
  expect(screen.queryByText('Your tokens now')).toBeNull()
})
