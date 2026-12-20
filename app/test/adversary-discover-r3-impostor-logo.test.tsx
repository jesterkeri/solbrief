/// <reference types="jest" />
// Discover adversary r3. Goal: the screen shows a wrong token. The app draws a real token's logo (JUP, BONK, SOL...)
// for any row whose symbol or pool name starts with that symbol, whatever coin or mint the row is. CoinGecko's
// solana-ecosystem and trending lists hold look-alike coins and pools, so an impostor "BONK" would wear BONK's logo.
// A look-alike must get the first-letter fallback ("B"), as any token the app has no logo for does.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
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

test("a coin that is not CoinGecko's bonk but has the symbol BONK does not wear the real BONK logo", async () => {
  answers.movers = [
    {
      current_price: 0.01,
      id: 'fake-bonk-impostor',
      name: 'Fake Bonk',
      price_change_percentage_24h: 30,
      symbol: 'bonk',
      total_volume: 5_000_000,
    },
  ]
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('Fake Bonk')).toBeTruthy()
  // the first-letter fallback of a token with no logo
  expect(screen.queryByText('B', { includeHiddenElements: true })).toBeTruthy()
})

test('a pool whose base token is not the real SOL mint but is named "SOL / USDC" does not wear the real SOL logo', async () => {
  answers.trending = {
    data: [
      {
        attributes: {
          address: 'FakePoolAddr1111111111111111111111111111111',
          base_token_price_usd: '0.5',
          name: 'SOL / USDC',
          price_change_percentage: { h24: '4' },
          reserve_in_usd: '1000',
          volume_usd: { h24: '2000' },
        },
        id: 'solana_FakePoolAddr1111111111111111111111111111111',
        relationships: {
          base_token: { data: { id: 'solana_FakeMint11111111111111111111111111111111111', type: 'token' } },
        },
      },
    ],
  }
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('SOL / USDC')).toBeTruthy()
  expect(screen.queryByText('S', { includeHiddenElements: true })).toBeTruthy()
})
