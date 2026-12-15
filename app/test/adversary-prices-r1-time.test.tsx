/// <reference types="jest" />
// Spec: each followed token is shown with its price, 24 h move and "the time of the reading"; an old or
// malformed price is never shown as if it were current.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const quiet = { ...require('./fixtures/brief-replay-quiet.json'), items: [], push: null, sample: false }
let prices: unknown
global.fetch = jest.fn(async (url: string) => ({
  json: async () => (url.includes('/coingecko/price') ? prices : quiet),
  ok: true,
  status: 200,
})) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')

const me = { ...EMPTY_PROFILE, done: true, tokens: ['JUP', 'BONK'], watch: { dev: false, market: true, work: false } }
let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $profile.set(me)
  $replay.set(null)
})
afterEach(() => qc.clear())

const nowSec = () => Math.floor(Date.now() / 1000)

test('a price whose reading has no time is not shown without a time', async () => {
  // CoinGecko answered a price for each token and left last_updated_at out of one of them.
  prices = {
    bonk: { usd: 0.00000179, usd_24h_change: -4.2 },
    'jupiter-exchange-solana': { last_updated_at: nowSec(), usd: 0.182159, usd_24h_change: -9.1 },
  }
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$0.18')).toBeTruthy()
  // Either the time is shown for the reading, or the undated price is not shown as a price.
  const timed = screen.queryAllByText(/^Prices at /).length > 0
  const bonkShown = screen.queryByText('$0.0000018') !== null
  expect(timed || !bonkShown).toBe(true)
})

test('a reading from two days ago is not shown as a current price under "Your tokens now"', async () => {
  const twoDaysAgo = nowSec() - 2 * 86400
  prices = {
    bonk: { last_updated_at: twoDaysAgo, usd: 0.00000179, usd_24h_change: -4.2 },
    'jupiter-exchange-solana': { last_updated_at: twoDaysAgo, usd: 0.182159, usd_24h_change: -9.1 },
  }
  await render(wrap(<BriefFeatureFeed />))
  await screen.findByText('Your tokens now')
  await new Promise((r) => setTimeout(r, 50))
  // an old reading must be hidden or flagged as old; showing the price and its 24 h move plainly is the defect
  expect(screen.queryByText('$0.18') === null || screen.queryAllByText(/old|stale|ago|outdated/i).length > 0).toBe(true)
})
