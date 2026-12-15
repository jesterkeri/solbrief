/// <reference types="jest" />
// Behaviours token-prices.test.tsx claims to protect but does not pin: each test here passes on the code as it is
// and fails on a one-line mutation of it (the mutation is named in the test).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const quiet = { ...require('./fixtures/brief-replay-quiet.json'), items: [], push: null, sample: false }
let prices: { body: unknown; status: number }
global.fetch = jest.fn(async (url: string) => {
  const r = url.includes('/coingecko/price') ? prices : { body: quiet, status: 200 }
  return { json: async () => r.body, ok: r.status === 200, status: r.status }
}) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')

const me = { ...EMPTY_PROFILE, done: true, tokens: ['JUP', 'SOL'], watch: { dev: false, market: true, work: false } }
let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $profile.set(me)
  $replay.set(null)
})
afterEach(() => qc.clear())

const JUP = 'jupiter-exchange-solana'

// mutation: `.sort()[0]` -> `.sort().reverse()[0]` (the newest reading instead of the oldest)
test('the time shown is the oldest reading of the tokens shown', async () => {
  prices = {
    body: {
      [JUP]: { last_updated_at: 1797330884, usd: 0.182159, usd_24h_change: -9.1 }, // 10:34:44 UTC
      solana: { last_updated_at: 1797334500, usd: 55.59, usd_24h_change: -2.9 }, // 11:35:00 UTC
    },
    status: 200,
  }
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('Prices at 10:34 UTC, 15 Dec')).toBeTruthy()
  expect(screen.queryByText('Prices at 11:35 UTC, 15 Dec')).toBeNull()
})

// mutation: `shown.length ?` -> `data ?` before the credit
test('no credit and no time when CoinGecko answered but had no usable price for any followed token', async () => {
  prices = { body: { [JUP]: { usd: null }, solana: { usd: 'oops' } }, status: 200 }
  await render(wrap(<BriefFeatureFeed />))
  await waitFor(() => expect(screen.getAllByText('No price right now')).toHaveLength(2))
  expect(screen.queryByText('Powered by CoinGecko API')).toBeNull()
  expect(screen.queryByText(/^Prices at/)).toBeNull()
})

// mutations: drop `usd <= 0`; let `fin` accept numeric strings
test.each([
  ['zero', 0],
  ['negative', -3],
  ['a string', '55.59'],
  ['not finite', 1e999],
])('a price that is %s is never shown', async (_, usd) => {
  prices = {
    body: {
      [JUP]: { last_updated_at: 1797330884, usd: 0.182159, usd_24h_change: -9.1 },
      solana: { last_updated_at: 1797330884, usd, usd_24h_change: -2.9 },
    },
    status: 200,
  }
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$0.18')).toBeTruthy()
  expect(screen.getByText('No price right now')).toBeTruthy()
  expect(screen.queryByText('$0')).toBeNull()
  expect(screen.queryByText('$55.59')).toBeNull()
})

// mutation: a missing 24 h move shown as `0%`
test('a missing 24 h move says so and never shows 0%', async () => {
  prices = {
    body: {
      [JUP]: { last_updated_at: 1797330884, usd: 0.182159 },
      solana: { last_updated_at: 1797330884, usd: 55.59, usd_24h_change: 'x' },
    },
    status: 200,
  }
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$0.18')).toBeTruthy()
  expect(screen.getAllByText('No 24 h move')).toHaveLength(2)
  expect(screen.queryByText(/0%/)).toBeNull()
})

// mutation: after a failed update the error line says nothing about the prices being old
test('when an update fails the earlier prices stay with their time and a message that they were not updated', async () => {
  prices = { body: { [JUP]: { last_updated_at: 1797330884, usd: 0.182159, usd_24h_change: -9.1 } }, status: 200 }
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$0.18')).toBeTruthy()
  prices = { body: { error: 'x' }, status: 502 }
  await qc.refetchQueries({ queryKey: ['prices'] })
  expect(await screen.findByText('We could not update the prices.')).toBeTruthy()
  expect(screen.getByText('$0.18')).toBeTruthy()
  expect(screen.getByText('Prices at 10:34 UTC, 15 Dec')).toBeTruthy()
  prices = { body: { [JUP]: { last_updated_at: 1797330884, usd: 0.182159, usd_24h_change: -9.1 } }, status: 200 }
  await fireEvent.press(screen.getByText('Try again'))
  await waitFor(() => expect(screen.queryByText('We could not update the prices.')).toBeNull())
})
