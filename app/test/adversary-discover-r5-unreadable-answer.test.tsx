/// <reference types="jest" />
// Discover adversary r5. Spec: "Rows already shown stay after a failed refresh, with a line saying it could not
// update" and "Real data or a clear error". A CoinGecko answer that is a list of 100 coins (or pools) but where not
// one of them can be read (every price or volume is null, a renamed field) is an answer the app cannot use. It must be
// an error for that section: the rows already shown stay with "We could not update ...", and on a first load the
// section says it could not load, not that "No Solana coin traded enough to rank" (a claim nobody checked).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: () => {} } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
let answers: Record<string, unknown>
global.fetch = jest.fn(async (url: string) => {
  const key = url.includes('/discover') ? 'lists' : url.includes('/trending') ? 'trending' : 'movers'
  return { json: async () => answers[key], ok: true, status: 200 }
}) as unknown as typeof fetch

const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  answers = { lists: { jobs: [], now: NOW, opportunities: [], sdk: [] }, movers: [], trending: { data: [] } }
})
afterEach(() => qc.clear())

const goodCoin = {
  current_price: 2.5,
  id: 'goodcoin',
  name: 'Good Coin',
  price_change_percentage_24h: 40,
  symbol: 'good',
  total_volume: 5_000_000,
}
const unreadableCoins = Array.from({ length: 100 }, (_, i) => ({
  current_price: null,
  id: `coin${i}`,
  name: `Coin ${i}`,
  price_change_percentage_24h: null,
  symbol: `c${i}`,
  total_volume: null,
}))
const goodPool = {
  attributes: {
    address: 'GoodPool',
    base_token_price_usd: '0.5',
    name: 'GOOD / SOL',
    price_change_percentage: { h24: '4' },
    reserve_in_usd: '1000',
    volume_usd: { h24: '2000' },
  },
  id: 'solana_GoodPool',
}
const unreadablePools = Array.from({ length: 20 }, (_, i) => ({
  id: `solana_p${i}`,
  attributes: { address: null, name: null },
}))

test('movers: a refresh whose 100 coins are all unreadable keeps the rows shown and says it could not update', async () => {
  answers.movers = [goodCoin]
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('Good Coin')).toBeTruthy()
  answers.movers = unreadableCoins
  await qc.refetchQueries({ queryKey: ['discover', 'movers'] })
  await waitFor(() => expect(screen.getAllByText(/We could not update the top movers/).length).toBeGreaterThan(0))
  expect(screen.getByText('Good Coin')).toBeTruthy()
})

test('movers: a first answer of 100 unreadable coins is an error, not "No Solana coin traded enough to rank"', async () => {
  answers.movers = unreadableCoins
  await render(wrap(<BriefFeatureDiscover />))
  await waitFor(() => expect(screen.queryByLabelText('Loading the top movers')).toBeNull())
  expect(screen.queryByText('No Solana coin traded enough to rank.')).toBeNull()
  expect(screen.getAllByText(/We could not load the top movers/).length).toBeGreaterThan(0)
})

test('trending: a refresh whose 20 pools are all unreadable keeps the rows shown and says it could not update', async () => {
  answers.trending = { data: [goodPool] }
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('GOOD / SOL')).toBeTruthy()
  answers.trending = { data: unreadablePools }
  await qc.refetchQueries({ queryKey: ['discover', 'trending'] })
  await waitFor(() => expect(screen.getAllByText(/We could not update the trending pools/).length).toBeGreaterThan(0))
  expect(screen.getByText('GOOD / SOL')).toBeTruthy()
})
