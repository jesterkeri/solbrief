/// <reference types="jest" />
// Regression tests for Codex's Discover review, round 2 (new findings N6 to N10, app side).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
// useFocusEffect runs its effect once, and keeps its cleanup so a test can move to another tab (blur).
let mockBlur: (() => void) | undefined
jest.mock('expo-router', () => ({
  router: { navigate: () => {} },
  useFocusEffect: (cb: () => (() => void) | undefined) => {
    const { useEffect } = require('react')
    useEffect(() => {
      mockBlur = cb() ?? undefined
    }, [cb])
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const listing = (id: string, over: Record<string, unknown> = {}) => ({
  deadline: '2026-12-21T12:00:00.000Z',
  evidence: { listingType: 'bounty', source: 'superteam', title: `Listing ${id}` },
  id,
  observedAt: '2026-12-17T12:00:00.000Z',
  subject: { listingSlug: id },
  type: 'opportunity',
  ...over,
})
const pool = (name: string, extra: Record<string, unknown> = {}, id = `solana_addr-${name}`) => ({
  attributes: { address: `addr-${name}`, name, price_change_percentage: { h24: '3' }, ...extra },
  id,
})
const coin = (id: string, change: number, extra: Record<string, unknown> = {}) => ({
  current_price: 2.5,
  id,
  name: `${id} coin`,
  price_change_percentage_24h: change,
  symbol: id.slice(0, 3),
  total_volume: 5_000_000,
  ...extra,
})

type Answer = { body: unknown; status: number; cache?: string }
let answers: Record<string, Answer[]>
const answering = jest.fn(async (url: string) => {
  const key = url.includes('/discover') ? 'lists' : url.includes('/trending') ? 'trending' : 'movers'
  const list = answers[key]!
  const a = list.length > 1 ? list.shift()! : list[0]!
  return {
    headers: { get: (h: string) => (h === 'x-cache' ? (a.cache ?? 'HIT') : null) },
    json: async () => a.body,
    ok: a.status === 200,
    status: a.status,
  }
})
global.fetch = answering as unknown as typeof fetch

const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')
const { parseTrending } = require('@/features/brief/data/discover-api')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
const LISTS = { jobs: [], now: NOW, opportunities: [listing('a')], sdk: [] }
beforeEach(() => {
  global.fetch = answering as unknown as typeof fetch
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  answers = {
    lists: [{ body: LISTS, status: 200 }],
    movers: [{ body: [coin('upone', 40)], status: 200 }],
    trending: [{ body: { data: [pool('SHACK / SOL')] }, status: 200 }],
  }
})
afterEach(() => qc.clear())

describe('Codex discover r2', () => {
  test("N6: a row with SOL's id but another token's name and symbol shows as Solana, SOL", async () => {
    answers.movers = [{ body: [coin('solana', 25, { name: 'Bonk', symbol: 'bonk' })], status: 200 }]
    await render(wrap(<BriefFeatureDiscover />))
    await waitFor(() => expect(screen.getByText('Solana')).toBeTruthy())
    expect(screen.queryByText('Bonk')).toBeNull()
    expect(screen.queryByText(/^bonk,/i)).toBeNull()
    expect(screen.getByText(/^SOL, /)).toBeTruthy()
  })

  test('N7: an address with spaces and the same pool by resource id are one pool', () => {
    const rows = parseTrending({
      data: [
        { attributes: { address: ' A ', name: 'A / SOL' } },
        { attributes: { name: 'A again' }, id: 'solana_A' },
        ...['B', 'C', 'D', 'E', 'F'].map((n) => pool(`${n} / SOL`, { address: n }, `solana_${n}`)),
      ],
    })
    expect(rows.map((p: { id: string }) => p.id).slice(0, 6)).toEqual(['A', 'B', 'C', 'D', 'E', 'F'])
  })

  test('N7: a row whose address and resource id disagree reserves neither, so the real pool B still shows', () => {
    const rows = parseTrending({
      data: [pool('A / SOL', { address: 'A' }, 'solana_B'), pool('B / SOL', { address: 'B' }, 'solana_B')],
    })
    expect(rows.map((p: { id: string; name: string }) => [p.id, p.name])).toEqual([['B', 'B / SOL']])
  })

  test('N8: an empty list then a failed refresh is the error with Try again, never "No open bounty"', async () => {
    answers.lists = [
      { body: { ...LISTS, opportunities: [] }, status: 200 },
      { body: { ...LISTS, opportunities: null }, status: 200 },
    ]
    await render(wrap(<BriefFeatureDiscover />))
    await waitFor(() => expect(screen.getByText('No open bounty or hackathon right now.')).toBeTruthy())
    await act(async () => {
      await qc.refetchQueries({ queryKey: ['discover', 'lists'] })
    })
    await waitFor(() => expect(screen.getByText('We could not load the opportunities')).toBeTruthy())
    expect(screen.queryByText('No open bounty or hackathon right now.')).toBeNull()
    expect(screen.getByText('Try again')).toBeTruthy()
  })

  test('N9: a tiny negative liquidity that rounds to -0 is missing, never $0', () => {
    const [p] = parseTrending({
      data: [pool('A / SOL', { reserve_in_usd: '-1e-400', volume_usd: { h24: '-1e-400' } })],
    })
    expect(p.liquidityUsd).toBeNull()
  })

  test('N10: with another tab in front, Discover stops polling; back in front, it polls again', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await waitFor(() => expect(screen.getByText('SHACK / SOL')).toBeTruthy())
    const interval = () =>
      ['lists', 'trending', 'movers'].map(
        (k) => qc.getQueryCache().find({ queryKey: ['discover', k] })!.observers[0]!.options.refetchInterval,
      )
    expect(interval()).toEqual([300_000, 300_000, 300_000])
    await act(async () => mockBlur!())
    expect(interval()).toEqual([false, false, false])
  })
})
