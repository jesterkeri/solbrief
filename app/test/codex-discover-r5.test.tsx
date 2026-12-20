/// <reference types="jest" />
// Regression tests for Codex's Discover review, round 5 (findings 1, 2, 3, 5 and 6 on the app side; 7's
// wording is held by codex-alerts-r3 and brief-event-refetch). The
// Worker side (1 and 4) is backend/test/codex-discover-r5.test.ts.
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
const { httpsLink } = require('@/features/brief/data/https-link')
const { describeEvent } = require('@/features/brief/data/describe-event')

const pool = (address: string, name?: string) => ({
  attributes: {
    address,
    base_token_price_usd: '1',
    ...(name ? { name } : {}),
    price_change_percentage: { h24: '5' },
    reserve_in_usd: '100000',
    volume_usd: { h24: '100000' },
  },
  id: `solana_${address}`,
  type: 'pool',
})
const project = (id: string, deadline: string) => listing(id, 'project', { deadline })
const H = 3_600_000
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString()

describe('Codex discover r5', () => {
  test('1: a link whose authority a browser cannot open is not a link, in the list or on the event page', () => {
    expect(httpsLink('https://example.invalid:bogus/path')).toBe(false)
    expect(httpsLink('https://example.org:8443/h')).toBe(true)
    const web = (url: string) =>
      listing('w', 'hackathon', {
        evidence: {
          deadlineQuote: 'Closes 1 Jan',
          foundBy: 'model',
          listingType: 'hackathon',
          source: 'web',
          title: 'H',
          url,
        },
      })
    const d = parseDiscover({
      jobs: [],
      now: NOW,
      opportunities: [web('https://example.invalid:bogus/path'), listing('a')],
      sdk: [],
    })
    expect(ids(d.opportunities)).toEqual(['a'])
    expect(describeEvent(web('https://example.invalid:bogus/path'), new Date(NOW)).link).toBeUndefined()
    expect(describeEvent(web('https://example.org/h'), new Date(NOW)).link?.url).toBe('https://example.org/h')
  })

  test("2: the event page counts a deadline from the read its event came from, not from the brief's", async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] })
    jest.setSystemTime(Date.parse(NOW))
    qc.setQueryData(briefKey(briefQuery($profile.get()), false), {
      items: [{ event: project('p', at(2 * H)), push: false, reasons: ['You build'] }],
      now: NOW,
      push: null,
      sample: false,
    })
    jest.setSystemTime(Date.parse(NOW) + H)
    qc.setQueryData(
      ['discover', 'lists'],
      parseDiscover({ jobs: [project('p', at(2 * H))], now: at(H), opportunities: [], sdk: [] }),
    )
    function Page() {
      const { item, at: when, brief } = useBriefEvent('p')
      return <Text>{item ? `${when} ${brief?.now}` : 'none'}</Text>
    }
    await render(wrap(<Page />))
    expect(screen.getByText(`${at(H)} ${NOW}`)).toBeTruthy()
  })

  test("3: the event's own newer read wins over Discover's and the brief's, when all three have it", async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] })
    jest.setSystemTime(Date.parse(NOW))
    qc.setQueryData(briefKey(briefQuery($profile.get()), false), {
      items: [{ event: project('p', at(5 * H)), push: false, reasons: ['You build'] }],
      now: NOW,
      push: null,
      sample: false,
    })
    jest.setSystemTime(Date.parse(NOW) + H)
    qc.setQueryData(
      ['discover', 'lists'],
      parseDiscover({ jobs: [project('p', at(6 * H))], now: at(H), opportunities: [], sdk: [] }),
    )
    jest.setSystemTime(Date.parse(NOW) + 2 * H)
    qc.setQueryData(['event', 'p'], {
      items: [{ event: project('p', at(7 * H)), push: false, reasons: [] }],
      now: at(2 * H),
      push: null,
      sample: false,
    })
    function Page() {
      const { item, at: when } = useBriefEvent('p')
      return <Text>{item ? `${item.event.deadline} ${when} ${item.reasons[0]}` : 'none'}</Text>
    }
    await render(wrap(<Page />))
    expect(screen.getByText(`${at(7 * H)} ${at(2 * H)} You build`)).toBeTruthy()
  })

  test('5: a trending list that left out a row it could not read is read again on return, even within 2.5 minutes', async () => {
    answers.trending = [
      { body: { data: [pool('AAA1'.padEnd(32, '1'), 'AAA / SOL'), pool('BBB1'.padEnd(32, '1'))] }, status: 200 },
      {
        body: { data: [pool('AAA1'.padEnd(32, '1'), 'AAA / SOL'), pool('BBB1'.padEnd(32, '1'), 'BBB / SOL')] },
        status: 200,
      },
    ]
    await render(wrap(<BriefFeatureDiscover />))
    await waitFor(() => expect(screen.getByText('AAA / SOL')).toBeTruthy())
    expect(screen.queryByText('BBB / SOL')).toBeNull()
    await act(async () => mockBlur!())
    await act(async () => {
      mockBlur = mockFocusCb!() ?? undefined
    })
    expect(await screen.findByText('BBB / SOL')).toBeTruthy()
  })

  test("6: a coin we do not know, shown under a known coin's name and symbol, is told apart when the known one is not ranked", async () => {
    answers.movers = [{ body: [coin('bonk-copy', 66)], status: 200 }]
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText(/BONK \(CoinGecko id bonk-copy\)/)).toBeTruthy()
  })
})
