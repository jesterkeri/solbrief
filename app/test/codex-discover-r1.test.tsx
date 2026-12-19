/// <reference types="jest" />
// Regression tests for Codex's Discover review, round 1 (findings F5 to F10, app side).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: () => {} } }))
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
const { keepShown, parseDiscover, parseTrending } = require('@/features/brief/data/discover-api')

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

describe('Codex discover r1', () => {
  test('F5: a listing that does not name its source, or names the wrong one for its list, is not listed', () => {
    const d = parseDiscover({
      jobs: [listing('webjob', { evidence: { listingType: 'project', source: 'web', title: 'Web job' } })],
      now: NOW,
      opportunities: [listing('ok'), listing('nosource', { evidence: { listingType: 'bounty', title: 'No source' } })],
      sdk: [],
    })
    expect(d.opportunities.map((e: { id: string }) => e.id)).toEqual(['ok'])
    // Its only row was not a Superteam project: unreadable, not "no job open".
    expect(d.jobs).toBeNull()
    expect(d.unreadable).toEqual(['jobs'])
  })

  test('F7: a top mover with no price still ranks, with its price left out', async () => {
    answers.movers = [{ body: [coin('noprice', 25, { current_price: null }), coin('small', 2)], status: 200 }]
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('noprice coin')).toBeTruthy()
    expect(screen.getByText('small coin')).toBeTruthy()
  })

  test("F8: a row with SOL's id and symbol but another name shows as Solana, never under the other name", async () => {
    answers.movers = [{ body: [coin('solana', 25, { name: 'Bonk', symbol: 'sol' })], status: 200 }]
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('Solana')).toBeTruthy()
    expect(screen.queryByText('Bonk')).toBeNull()
  })

  test('F9: one pool named by its address in one row and by its resource id in another is listed once', () => {
    const rows = [
      pool('A / SOL', { address: 'A' }, 'solana_A'),
      pool('A / SOL', { address: undefined }, 'solana_A'),
      ...['B', 'C', 'D', 'E', 'F'].map((x) => pool(`${x} / SOL`)),
    ]
    const out = parseTrending({ data: rows })
    expect(out.map((p: { id: string }) => p.id)).toEqual([
      'A',
      'addr-B / SOL',
      'addr-C / SOL',
      'addr-D / SOL',
      'addr-E / SOL',
      'addr-F / SOL',
    ])
  })

  test('F10: a list kept after a failed refresh keeps the time it was read, so its rows are not described as closed', async () => {
    const first = parseDiscover({
      ...LISTS,
      opportunities: [listing('soon', { deadline: '2026-12-18T12:30:00.000Z' })],
    })
    const later = keepShown(
      parseDiscover({ jobs: [], now: '2026-12-18T13:00:00.000Z', opportunities: 'oops', sdk: [] }),
      first,
    )
    expect(later.opportunities.map((e: { id: string }) => e.id)).toEqual(['soon'])
    expect(later.asOf.opportunities).toBe(NOW)
    expect(later.asOf.jobs).toBe('2026-12-18T13:00:00.000Z')

    answers.lists = [
      { body: { ...LISTS, opportunities: [listing('soon', { deadline: '2026-12-18T12:30:00.000Z' })] }, status: 200 },
      { body: { jobs: [], now: '2026-12-18T13:00:00.000Z', opportunities: 'oops', sdk: [] }, status: 200 },
    ]
    await render(wrap(<BriefFeatureDiscover />))
    await screen.findByText('Listing soon')
    await act(async () => {
      await qc.refetchQueries({ queryKey: ['discover', 'lists'] })
    })
    await waitFor(() => expect(screen.getByText('We could not update the opportunities.')).toBeTruthy())
    expect(screen.getByText('Listing soon')).toBeTruthy()
    expect(screen.queryByText('Closed')).toBeNull()
  })

  describe('F6: a STALE market answer is not taken as current', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    test('a stale answer is asked again, and the fresh one is shown', async () => {
      answers.trending = [
        { body: { data: [pool('OLD / SOL')] }, cache: 'STALE', status: 200 },
        { body: { data: [pool('NEW / SOL')] }, status: 200 },
      ]
      await render(wrap(<BriefFeatureDiscover />))
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3500)
      })
      expect(await screen.findByText('NEW / SOL')).toBeTruthy()
      expect(screen.queryByText('OLD / SOL')).toBeNull()
    })

    test('stale every time: the rows from before stay, and the section says it could not update', async () => {
      await render(wrap(<BriefFeatureDiscover />))
      await screen.findByText('SHACK / SOL')
      answers.trending = [{ body: { data: [pool('OLD / SOL')] }, cache: 'STALE', status: 200 }]
      await act(async () => {
        const done = qc.refetchQueries({ queryKey: ['discover', 'trending'] })
        await jest.advanceTimersByTimeAsync(10_000)
        await done
      })
      expect(screen.getByText('We could not update the trending pools.')).toBeTruthy()
      expect(screen.getByText('SHACK / SOL')).toBeTruthy()
      expect(screen.queryByText('OLD / SOL')).toBeNull()
    })
  })
})
