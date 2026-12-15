/// <reference types="jest" />
// Spec 3: "A fresh price should not settle into being called old", "whatever the phone's clock says". The phone's
// clock runs 3 hours ahead and a price request fails (react-query stamps errorUpdatedAt with that wrong time).
// Automatic time then corrects the clock and the next request succeeds with a reading a minute old. The price
// is fresh and must not be called "over an hour old".
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const quiet = { ...require('./fixtures/brief-replay-quiet.json'), items: [], push: null, sample: false }
const realNow = Date.now.bind(Date)
const HOUR = 3_600_000
let phoneOffset = 3 * HOUR
let priceStatus = 502
const reading = Math.floor(realNow() / 1000) - 60
global.fetch = jest.fn(async (url: string) => {
  const isPrice = url.includes('/coingecko/price')
  const status = isPrice ? priceStatus : 200
  return {
    headers: { get: (h: string) => (h.toLowerCase() === 'date' ? new Date(realNow()).toUTCString() : null) },
    json: async () =>
      isPrice
        ? { 'jupiter-exchange-solana': { last_updated_at: reading, usd: 0.182159, usd_24h_change: -9.1 } }
        : quiet,
    ok: status === 200,
    status,
  }
}) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')

const me = { ...EMPTY_PROFILE, done: true, tokens: ['JUP'], watch: { dev: false, market: true, work: false } }
let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $profile.set(me)
  $replay.set(null)
})
afterEach(() => {
  jest.restoreAllMocks()
  qc.clear()
})

test('a fresh price is not called old because an earlier failure was stamped by a wrong, later clock', async () => {
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + phoneOffset)

  await render(wrap(<BriefFeatureFeed />))
  await waitFor(() => expect(screen.getByText('We could not load the prices.')).toBeTruthy())

  // The clock is corrected to the true time and the retry works.
  phoneOffset = 0
  priceStatus = 200
  await qc.refetchQueries({ queryKey: ['prices'] })
  expect(await screen.findByText('$0.18')).toBeTruthy()
  expect(screen.queryByText('We could not load the prices.')).toBeNull()
  expect(screen.queryByText('We could not update the prices.')).toBeNull()

  expect(screen.queryByText(/over an hour old/)).toBeNull()
})
