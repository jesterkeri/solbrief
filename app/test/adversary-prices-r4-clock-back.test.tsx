/// <reference types="jest" />
// Spec 3: "never shown as current when it is over an hour old, whatever the phone's clock says and however long
// the app was in the background." The phone's clock runs 3 hours ahead when the price is read (the server's Date
// header gives the true age), then is corrected to the true time (automatic time switched on). Two true hours
// later the server cannot be reached. The reading is two hours old and must be said to be old.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { AppState } from 'react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const quiet = { ...require('./fixtures/brief-replay-quiet.json'), items: [], push: null, sample: false }
const realNow = Date.now.bind(Date)
const HOUR = 3_600_000
// The true time and how far the phone's clock is from it.
let trueOffset = 0
let phoneOffset = 3 * HOUR
let priceStatus = 200
const reading = Math.floor(realNow() / 1000) - 60
global.fetch = jest.fn(async (url: string) => {
  const isPrice = url.includes('/coingecko/price')
  const status = isPrice ? priceStatus : 200
  return {
    headers: {
      get: (h: string) => (h.toLowerCase() === 'date' ? new Date(realNow() + trueOffset).toUTCString() : null),
    },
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

test('a price two true hours old is said to be old after the phone clock was corrected backwards', async () => {
  const handlers: ((s: string) => void)[] = []
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => {
    handlers.push(h)
    return { remove: () => undefined }
  }) as never)
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + phoneOffset)

  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$0.18')).toBeTruthy()
  expect(screen.queryByText(/over an hour old/)).toBeNull()

  // Two true hours pass; the phone's clock now shows the true time (3 hours back from where it was). No server.
  trueOffset = 2 * HOUR
  phoneOffset = 2 * HOUR
  priceStatus = 502
  await qc.refetchQueries({ queryKey: ['prices'] })
  await waitFor(() => expect(screen.getByText('We could not update the prices.')).toBeTruthy())
  // The app comes back to the front, as after any real two hours away.
  await act(async () => handlers.forEach((h) => h('active')))

  expect(screen.getByText('$0.18')).toBeTruthy()
  expect(screen.getByText(/over an hour old/)).toBeTruthy()
})
