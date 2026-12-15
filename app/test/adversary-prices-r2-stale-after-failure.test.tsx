/// <reference types="jest" />
// Spec: "an old one is never passed off as current." The screen already got a fresh reading, then the phone
// loses the server for two hours (the next update fails). The old price stays on screen, and the notice
// "These prices are over an hour old." is decided against the time the last fetch succeeded, not against now,
// so it never appears however old the reading gets.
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
let priceStatus = 200
let priceBody: unknown
global.fetch = jest.fn(async (url: string) => {
  const isPrice = url.includes('/coingecko/price')
  const status = isPrice ? priceStatus : 200
  return { json: async () => (isPrice ? priceBody : quiet), ok: status === 200, status }
}) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')

const me = { ...EMPTY_PROFILE, done: true, tokens: ['JUP'], watch: { dev: false, market: true, work: false } }
let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
const realNow = Date.now.bind(Date)
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $profile.set(me)
  $replay.set(null)
})
afterEach(() => {
  jest.restoreAllMocks()
  qc.clear()
})

test('two hours after the last good reading, a failed update does not leave the price looking current', async () => {
  const readingAt = Math.floor(realNow() / 1000) - 60
  priceBody = { 'jupiter-exchange-solana': { last_updated_at: readingAt, usd: 0.182159, usd_24h_change: -9.1 } }
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$0.18')).toBeTruthy()
  expect(screen.queryByText(/over an hour old/)).toBeNull()

  // Two hours pass and the server cannot be reached: the next update fails.
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + 2 * 3_600_000)
  priceStatus = 502
  await qc.refetchQueries({ queryKey: ['prices'] })
  await waitFor(() => expect(screen.getByText('We could not update the prices.')).toBeTruthy())

  // The two hour old price is still on screen, so the screen must say it is old.
  expect(screen.getByText('$0.18')).toBeTruthy()
  expect(screen.getByText(/over an hour old/)).toBeTruthy()
})
