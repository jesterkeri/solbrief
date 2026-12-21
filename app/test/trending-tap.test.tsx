/// <reference types="jest" />
// Discover's Trending rows open the token checker on the pool's base token. A row whose base token CoinGecko does not
// give as a Solana address stays plain text: it is not a button and a press does nothing.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
const mockNavigate = jest.fn()
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: (a: unknown) => mockNavigate(a) } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const realTrending = require('../src/features/brief/data/fixtures/solana-trending-pools.json')
const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')
const { baseTokenAddress, parseTrending } = require('@/features/brief/data/discover-api')

// Two real base tokens from the saved CoinGecko answer (SAKURA / SOL and AgenC / SOL).
const SAKURA = 'EWiVNxCqNatzV2paBHyfKUwGLnk7WKs9uZTA5jkTpump'
const WSOL = 'So11111111111111111111111111111111111111112'
const pool = (name: string, base: unknown) => ({
  attributes: {
    address: `addr-${name}`,
    base_token_price_usd: '0.0421',
    name,
    price_change_percentage: { h24: '3.1' },
    reserve_in_usd: '250000',
    volume_usd: { h24: '1200000' },
  },
  id: `solana_addr-${name}`,
  ...(base === undefined ? {} : { relationships: { base_token: base } }),
})
const tokenRel = (id: string, type = 'token') => ({ data: { id, type } })

describe('the base token of a trending pool', () => {
  test('on the real answer, every row shown carries the base token CoinGecko names for it', () => {
    const pools = parseTrending(realTrending)
    expect(pools.map((p: { token: string | null }) => p.token)).toEqual(
      realTrending.data
        .slice(0, 6)
        .map((r: { relationships: { base_token: { data: { id: string } } } }) =>
          r.relationships.base_token.data.id.slice('solana_'.length),
        ),
    )
    expect(pools[0].token).toBe(SAKURA)
  })

  test('read trimmed; missing, not a token, not on Solana or not an address gives none', () => {
    expect(baseTokenAddress(pool('A / SOL', tokenRel(`  solana_${SAKURA}  `)))).toBe(SAKURA)
    expect(baseTokenAddress(pool('A / SOL', tokenRel(`solana_ ${SAKURA}`)))).toBe(SAKURA)
    expect(baseTokenAddress(pool('A / SOL', undefined))).toBeNull()
    expect(baseTokenAddress(pool('A / SOL', { data: null }))).toBeNull()
    expect(baseTokenAddress(pool('A / SOL', tokenRel(`solana_${SAKURA}`, 'dex')))).toBeNull()
    expect(baseTokenAddress(pool('A / SOL', tokenRel(`eth_${SAKURA}`)))).toBeNull()
    expect(baseTokenAddress(pool('A / SOL', tokenRel(SAKURA)))).toBeNull()
    expect(baseTokenAddress(pool('A / SOL', tokenRel('solana_pumpswap')))).toBeNull()
    expect(baseTokenAddress(pool('A / SOL', tokenRel('solana_')))).toBeNull()
    expect(baseTokenAddress(pool('A / SOL', { data: { id: 42, type: 'token' } }))).toBeNull()
    expect(baseTokenAddress({ ...pool('A / SOL', undefined), relationships: 'x' })).toBeNull()
  })

  test('a row without a readable base token is still listed, only not tappable', () => {
    const [p] = parseTrending({ data: [pool('NOBASE / SOL', tokenRel('solana_notanaddress'))] })
    expect(p.name).toBe('NOBASE / SOL')
    expect(p.token).toBeNull()
  })
})

describe('tapping a trending row', () => {
  let qc: QueryClient
  const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    mockNavigate.mockClear()
    const trending = { data: [pool('SAKURA / SOL', tokenRel(`solana_${SAKURA}`)), pool('NOBASE / SOL', undefined)] }
    global.fetch = jest.fn(async (url: string) => {
      const body = url.includes('/trending')
        ? trending
        : url.includes('/discover')
          ? { jobs: [], now: '2026-12-18T12:00:00.000Z', opportunities: [], sdk: [] }
          : []
      return { json: async () => body, ok: true, status: 200 }
    }) as unknown as typeof fetch
  })
  afterEach(() => qc.clear())

  test('opens the token checker on the base token, not the pool', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await fireEvent.press(await screen.findByText('SAKURA / SOL'))
    expect(mockNavigate).toHaveBeenCalledTimes(1)
    expect(mockNavigate).toHaveBeenCalledWith({ params: { address: SAKURA }, pathname: '/token' })
  })

  test('only a row with a base token is a button', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await screen.findByText('NOBASE / SOL')
    const buttons = screen.getAllByHintText('Opens the token check for this token')
    expect(buttons).toHaveLength(1)
    expect(screen.getByRole('button', { name: /SAKURA \/ SOL/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /NOBASE \/ SOL/ })).toBeNull()
    await fireEvent.press(screen.getByText('NOBASE / SOL'))
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  test('the base token used is the one CoinGecko names, whatever the pool name says first', async () => {
    const trending = { data: [pool('SOL / SAKURA', tokenRel(`solana_${WSOL}`))] }
    global.fetch = jest.fn(async (url: string) => ({
      json: async () =>
        url.includes('/trending')
          ? trending
          : url.includes('/discover')
            ? { jobs: [], now: '2026-12-18T12:00:00.000Z', opportunities: [], sdk: [] }
            : [],
      ok: true,
      status: 200,
    })) as unknown as typeof fetch
    await render(wrap(<BriefFeatureDiscover />))
    await fireEvent.press(await screen.findByText('SOL / SAKURA'))
    expect(mockNavigate).toHaveBeenCalledWith({ params: { address: WSOL }, pathname: '/token' })
  })
})
