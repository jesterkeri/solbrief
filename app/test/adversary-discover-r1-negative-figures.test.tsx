/// <reference types="jest" />
// Discover adversary r1: CoinGecko's onchain numbers arrive as text. A negative traded volume or pool size is
// impossible, so it must be shown as missing. The formatter for dollars takes the absolute value, so a "-5000000"
// volume used to read as a real "$5M traded".
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: () => {} } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const answering = jest.fn(async (url: string) => {
  const body = url.includes('/discover')
    ? { jobs: [], now: NOW, opportunities: [], sdk: [] }
    : url.includes('/trending')
      ? {
          data: [
            {
              attributes: {
                address: 'addr-NEG',
                base_token_price_usd: '0.5',
                name: 'NEG / SOL',
                price_change_percentage: { h24: '3' },
                reserve_in_usd: '-7000000',
                volume_usd: { h24: '-5000000' },
              },
              id: 'solana_addr-NEG',
            },
          ],
        }
      : []
  return { json: async () => body, ok: true, status: 200 }
})
global.fetch = answering as unknown as typeof fetch

const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')
const { parseTrending } = require('@/features/brief/data/discover-api')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => qc.clear())

describe('an impossible negative figure is shown as missing', () => {
  test('the screen does not turn a negative volume or pool size into a positive amount', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('NEG / SOL')).toBeTruthy()
    expect(screen.queryByText(/\$5M traded/)).toBeNull()
    expect(screen.queryByText(/\$7M in the pool/)).toBeNull()
  })

  test('the parser does not keep a negative volume or pool size', () => {
    const [p] = parseTrending({
      data: [
        {
          attributes: {
            address: 'a',
            name: 'NEG / SOL',
            reserve_in_usd: '-7000000',
            volume_usd: { h24: '-5000000' },
          },
          id: 'x',
        },
      ],
    })
    expect(p.volume24hUsd === null || p.volume24hUsd >= 0).toBe(true)
    expect(p.liquidityUsd === null || p.liquidityUsd >= 0).toBe(true)
  })
})

describe('only a decimal number that CoinGecko sent counts', () => {
  test('text that is not a decimal number (hex) is not read as a price', () => {
    const [p] = parseTrending({
      data: [{ attributes: { address: 'a', base_token_price_usd: '0x10', name: 'HEX / SOL' }, id: 'x' }],
    })
    expect(p.priceUsd).toBeNull()
  })
})
