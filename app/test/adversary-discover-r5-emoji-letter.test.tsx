/// <reference types="jest" />
// Discover adversary r5. Goal: a broken screen on an answer CoinGecko could really send. Memecoin pool and coin names
// often start with an emoji. A token the app has no logo for gets its first letter in a round badge, and TokenLogo
// takes it with symbol.slice(0, 1), which cuts an emoji (two UTF-16 units) in half and draws a lone surrogate.
// The badge must show the whole first character.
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

const lone = (s: string) => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s)

test('a trending pool whose name starts with an emoji shows the whole emoji in its badge, not half of it', async () => {
  answers.trending = {
    data: [
      {
        attributes: {
          address: 'EmojiPool1111111111111111111111111111111111',
          base_token_price_usd: '0.5',
          name: '\u{1F415}DOGE / SOL',
          price_change_percentage: { h24: '4' },
          reserve_in_usd: '1000',
          volume_usd: { h24: '2000' },
        },
        id: 'solana_EmojiPool1111111111111111111111111111111111',
      },
    ],
  }
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('\u{1F415}DOGE / SOL')).toBeTruthy()
  expect(screen.queryByText('\u{1F415}', { includeHiddenElements: true })).toBeTruthy()
  expect(
    screen
      .queryAllByText(/^[\ud800-\udbff]$/, { includeHiddenElements: true })
      .filter((n) => lone(String(n.props.children))),
  ).toHaveLength(0)
})

test('a mover whose symbol starts with an emoji shows the whole emoji in its badge, not half of it', async () => {
  answers.movers = [
    {
      current_price: 0.01,
      id: 'emoji-coin',
      name: 'Emoji Coin',
      price_change_percentage_24h: 30,
      symbol: '\u{1F680}moon',
      total_volume: 5_000_000,
    },
  ]
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('Emoji Coin')).toBeTruthy()
  expect(screen.queryByText('\u{1F680}', { includeHiddenElements: true })).toBeTruthy()
})
