/// <reference types="jest" />
// Regression tests for Codex's Discover review, round 3 (findings 1, 2 and 9, and the app's own checks for 6 to 8).
// The Worker side is backend/test/codex-discover-r3.test.ts.
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
// useFocusEffect runs its effect on mount; the test moves to another tab (blur) and back (focus) by hand.
let mockBlur: (() => void) | undefined
let mockFocusCb: (() => (() => void) | undefined) | undefined
jest.mock('expo-router', () => ({
  router: { navigate: () => {} },
  useFocusEffect: (cb: () => (() => void) | undefined) => {
    const { useEffect } = require('react')
    mockFocusCb = cb
    useEffect(() => {
      mockBlur = cb() ?? undefined
    }, [cb])
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const listing = (id: string, kind = 'bounty', over: Record<string, unknown> = {}) => ({
  deadline: '2026-12-21T12:00:00.000Z',
  evidence: { listingType: kind, source: 'superteam', title: `Listing ${id}` },
  id,
  observedAt: '2026-12-17T12:00:00.000Z',
  subject: { listingSlug: id },
  type: 'opportunity',
  ...over,
})
const release = (id: string, publishedAt: string) => ({
  evidence: {
    major: 12,
    publishedAt,
    source: 'npm',
    url: 'https://www.npmjs.com/package/@solana/kit/v/12.1.0',
    version: '12.1.0',
  },
  id,
  observedAt: '2026-12-17T12:00:00.000Z',
  subject: { pkg: '@solana/kit' },
  type: 'sdk_major',
})
const coin = (id: string, change: number) => ({
  current_price: 180,
  id,
  name: 'Solana',
  price_change_percentage_24h: change,
  symbol: 'sol',
  total_volume: 5_000_000,
})

type Answer = { body: unknown; status: number }
let answers: Record<string, Answer[]>
const kindOf = (url: string) =>
  url.includes('/discover') ? 'lists' : url.includes('/trending') ? 'trending' : 'movers'
const answering = jest.fn(async (url: string) => {
  const list = answers[kindOf(url)]!
  const a = list.length > 1 ? list.shift()! : list[0]!
  return { headers: { get: () => 'HIT' }, json: async () => a.body, ok: a.status === 200, status: a.status }
})

const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')
const { parseDiscover, parseMovers } = require('@/features/brief/data/discover-api')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
const blur = () => act(async () => mockBlur!())
const focus = () =>
  act(async () => {
    mockBlur = mockFocusCb!() ?? undefined
  })
beforeEach(() => {
  answering.mockClear()
  global.fetch = answering as unknown as typeof fetch
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  answers = {
    lists: [{ body: { jobs: [], now: NOW, opportunities: [listing('a')], sdk: [] }, status: 200 }],
    movers: [{ body: [coin('solana', 4)], status: 200 }],
    trending: [{ body: { data: [] }, status: 200 }],
  }
})
afterEach(() => qc.clear())

describe('Codex discover r3', () => {
  test('1: a list that came back unreadable is read again on return, even within 2.5 minutes', async () => {
    answers.lists = [
      { body: { jobs: null, now: NOW, opportunities: [listing('a')], sdk: [] }, status: 200 },
      { body: { jobs: [listing('j', 'project')], now: NOW, opportunities: [listing('a')], sdk: [] }, status: 200 },
    ]
    await render(wrap(<BriefFeatureDiscover />))
    await waitFor(() => expect(screen.getByText('Listing a')).toBeTruthy())
    expect(screen.queryByText('Listing j')).toBeNull()
    await blur()
    await focus()
    expect(await screen.findByText('Listing j')).toBeTruthy()
  })

  test('2: moving to another tab cancels a read down to its request', async () => {
    const signals: AbortSignal[] = []
    global.fetch = jest.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signals.push(init.signal)
          init.signal.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    ) as unknown as typeof fetch
    await render(wrap(<BriefFeatureDiscover />))
    await waitFor(() => expect(signals).toHaveLength(3))
    await blur()
    expect(signals.map((s) => s.aborted)).toEqual([true, true, true])
  })

  test('2: behind another tab, a reconnect or a focus of the app starts no read', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await waitFor(() => expect(screen.getByText('Listing a')).toBeTruthy())
    await blur()
    // Every list is due: a query left on would read again on the next reconnect or focus.
    await act(async () => qc.invalidateQueries({ queryKey: ['discover'], refetchType: 'none' }))
    answering.mockClear()
    await act(async () => {
      onlineManager.setOnline(false)
      onlineManager.setOnline(true)
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    expect(answering).not.toHaveBeenCalled()
    focusManager.setFocused(undefined)
  })

  test('9: one coin is one trimmed id: never both a gainer and a loser, and a blank id is no coin', () => {
    const m = parseMovers([coin('solana', 6), coin(' solana ', -6), coin('', 9)])
    expect([...m.gainers, ...m.losers].map((c: { id: string }) => c.id)).toEqual(['solana'])
  })

  test('6 to 8: rows the screens could not describe are not listed', () => {
    const d = parseDiscover({
      jobs: [listing('hour24', 'project', { deadline: '2026-12-25T24:30:00.000Z' }), listing('job', 'project')],
      now: NOW,
      opportunities: [
        listing('blank', 'hackathon', {
          evidence: { deadlineQuote: ' ', listingType: 'hackathon', source: 'web', title: '  ', url: 'https://x.org' },
        }),
        listing('http', 'hackathon', {
          evidence: {
            deadlineQuote: 'Closes 1 Jan',
            listingType: 'hackathon',
            source: 'web',
            title: 'H',
            url: 'http://x.org',
          },
        }),
        listing('found', 'hackathon', {
          evidence: {
            deadlineQuote: 'Closes 1 Jan',
            listingType: 'hackathon',
            source: 'web',
            title: 'H',
            url: 'https://x.org',
          },
        }),
      ],
      sdk: [
        release('future', '2026-12-18T12:02:00.000Z'),
        release('hour24', '2026-12-17T24:30:00.000Z'),
        release('good', '2026-12-17T12:00:00.000Z'),
      ],
    })
    const ids = (l: { id: string }[] | null) => l?.map((e) => e.id)
    expect(ids(d.jobs)).toEqual(['job'])
    expect(ids(d.opportunities)).toEqual(['found'])
    expect(ids(d.sdk)).toEqual(['good'])
  })
})
