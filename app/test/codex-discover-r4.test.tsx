/// <reference types="jest" />
// Regression tests for Codex's Discover review, round 4 (findings 1, 8 and 9, and the app's own checks for 2, 3, 5
// and 7). The Worker side is backend/test/codex-discover-r4.test.ts.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { Text } from 'react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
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

const NOW = '2026-12-19T12:00:00.000Z'
const listing = (id: string, kind = 'bounty', over: Record<string, unknown> = {}) => ({
  deadline: '2026-12-22T12:00:00.000Z',
  evidence: { listingType: kind, source: 'superteam', title: `Listing ${id}` },
  id,
  observedAt: '2026-12-18T12:00:00.000Z',
  subject: { listingSlug: id },
  type: 'opportunity',
  ...over,
})
const release = (id: string, version: string, major: unknown, publishedAt?: string) => ({
  evidence: {
    major,
    ...(publishedAt ? { publishedAt } : {}),
    source: 'npm',
    url: `https://www.npmjs.com/package/@solana/kit/v/${version}`,
    version,
  },
  id,
  observedAt: '2026-12-18T12:00:00.000Z',
  subject: { pkg: '@solana/kit' },
  type: 'sdk_major',
})
const coin = (id: string, change: number, over: Record<string, unknown> = {}) => ({
  current_price: 1,
  id,
  name: 'Bonk',
  price_change_percentage_24h: change,
  symbol: 'bonk',
  total_volume: 200_000,
  ...over,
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
const { useBriefEvent } = require('@/features/brief/data/use-brief-event')
const { briefKey } = require('@/features/brief/data/brief-api')
const { briefQuery } = require('@/features/brief/data/profile')
const { $profile } = require('@/features/brief/data/profile-store')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
const ids = (l: { id: string }[] | null) => l?.map((e) => e.id)
beforeEach(() => {
  answering.mockClear()
  global.fetch = answering as unknown as typeof fetch
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  answers = {
    lists: [{ body: { jobs: [], now: NOW, opportunities: [listing('a')], partial: [], sdk: [] }, status: 200 }],
    movers: [{ body: [coin('bonk', 4)], status: 200 }],
    trending: [{ body: { data: [] }, status: 200 }],
  }
})
afterEach(() => {
  qc.clear()
  jest.useRealTimers()
})

describe('Codex discover r4', () => {
  test('1: the event page shows the release as Discover last read it when that read is newer than the brief', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] })
    jest.setSystemTime(Date.parse(NOW))
    const undated = release('sdk_kit', '12.1.0', 12)
    qc.setQueryData(briefKey(briefQuery($profile.get()), false), {
      items: [{ event: undated, push: false, reasons: ['You follow @solana/kit'] }],
      now: NOW,
      push: null,
      sample: false,
    })
    jest.setSystemTime(Date.parse(NOW) + 60_000)
    const dated = release('sdk_kit', '12.1.0', 12, '2026-12-03T09:00:00.000Z')
    qc.setQueryData(['discover', 'lists'], parseDiscover({ jobs: [], now: NOW, opportunities: [], sdk: [dated] }))
    function Page() {
      const { item } = useBriefEvent('sdk_kit')
      return <Text>{item ? `${item.event.evidence.publishedAt ?? 'no date'} · ${item.reasons[0]}` : 'none'}</Text>
    }
    await render(wrap(<Page />))
    expect(screen.getByText('2026-12-03T09:00:00.000Z · You follow @solana/kit')).toBeTruthy()
  })

  test('2: a list that left out a row it could not read is partial, from the Worker or from the app', () => {
    const fromWorker = parseDiscover({
      jobs: [listing('j', 'project')],
      now: NOW,
      opportunities: [],
      partial: ['jobs'],
      sdk: [],
    })
    expect(fromWorker.partial).toEqual(['jobs'])
    const fromApp = parseDiscover({
      jobs: [
        listing('j', 'project'),
        listing('untitled', 'project', { evidence: { listingType: 'project', source: 'superteam' } }),
      ],
      now: NOW,
      opportunities: [listing('a')],
      sdk: [],
    })
    expect(ids(fromApp.jobs)).toEqual(['j'])
    expect(fromApp.partial).toEqual(['jobs'])
    expect(fromApp.unreadable).toEqual([])
  })

  test('2: a partial list is read again on return, even within 2.5 minutes', async () => {
    answers.lists = [
      {
        body: { jobs: [listing('j', 'project')], now: NOW, opportunities: [], partial: ['jobs'], sdk: [] },
        status: 200,
      },
      {
        body: {
          jobs: [listing('j', 'project'), listing('k', 'project')],
          now: NOW,
          opportunities: [],
          partial: [],
          sdk: [],
        },
        status: 200,
      },
    ]
    await render(wrap(<BriefFeatureDiscover />))
    await waitFor(() => expect(screen.getByText('Listing j')).toBeTruthy())
    await act(async () => mockBlur!())
    await act(async () => {
      mockBlur = mockFocusCb!() ?? undefined
    })
    expect(await screen.findByText('Listing k')).toBeTruthy()
  })

  test('3: a web find whose link has no host is not listed', () => {
    const web = (id: string, url: string) =>
      listing(id, 'hackathon', {
        evidence: { deadlineQuote: 'Closes 1 Jan', listingType: 'hackathon', source: 'web', title: 'H', url },
      })
    const d = parseDiscover({
      jobs: [],
      now: NOW,
      opportunities: [web('nohost', 'https://?'), web('slash', 'https:///x'), web('ok', 'https://x.org/h')],
      sdk: [],
    })
    expect(ids(d.opportunities)).toEqual(['ok'])
  })

  test('5: a release whose version is not three whole numbers led by its major is not listed', () => {
    const d = parseDiscover({
      jobs: [],
      now: NOW,
      opportunities: [],
      sdk: [
        release('nul', '12.1.0\u0000broken', 12, '2026-12-03T09:00:00.000Z'),
        release('other', '13.0.0', 12, '2026-12-03T09:00:00.000Z'),
        release('ok', '12.1.0', 12, '2026-12-03T09:00:00.000Z'),
      ],
    })
    expect(ids(d.sdk)).toEqual(['ok'])
  })

  test('7: a negative volume too small for a number ("-0") is not a readable volume', () => {
    expect(() => parseMovers([coin('bonk', 4, { total_volume: '-0' })])).toThrow('could not be read')
  })

  test('8: two coins shown under the same name and symbol are told apart by their CoinGecko id', async () => {
    answers.movers = [{ body: [coin('bonk', 9), coin('bonk-copy', 5)], status: 200 }]
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText(/BONK \(CoinGecko id bonk-copy\)/)).toBeTruthy()
    expect(screen.getByText(/BONK \(CoinGecko id bonk\)/)).toBeTruthy()
  })

  test('9: coins that traded enough but did not move are not called too thinly traded', async () => {
    answers.movers = [{ body: [coin('bonk', 0)], status: 200 }]
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('No Solana coin that traded enough moved in the last 24 hours.')).toBeTruthy()
    expect(screen.queryByText('No Solana coin traded enough to rank.')).toBeNull()
  })
})
