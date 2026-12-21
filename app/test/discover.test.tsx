/// <reference types="jest" />
// The Discover tab: each section reads real data from our backend, or says clearly that it cannot, or that it is
// empty. A failing section never hides the others, and CoinGecko's credit sits beside the two sections it feeds.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
const mockOpenURL = jest.fn(async (_url: string) => true)
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpenURL(url) }))
const mockNavigate = jest.fn()
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: (a: unknown) => mockNavigate(a) } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const listing = (id: string, over: Record<string, unknown> = {}) => ({
  deadline: '2026-12-21T12:00:00.000Z',
  evidence: {
    listingType: 'bounty',
    rewardAmount: 1500,
    rewardToken: 'USDC',
    source: 'superteam',
    title: `Listing ${id}`,
  },
  id,
  observedAt: '2026-12-17T12:00:00.000Z',
  subject: { listingSlug: id },
  type: 'opportunity',
  ...over,
})
const pool = (name: string, h24: string, extra: Record<string, unknown> = {}) => ({
  attributes: {
    address: `addr-${name}`,
    base_token_price_usd: '0.0421',
    name,
    price_change_percentage: { h24 },
    reserve_in_usd: '250000.5',
    volume_usd: { h24: '1200000' },
    ...extra,
  },
  id: `solana_addr-${name}`,
})
const coin = (id: string, change: number | null, extra: Record<string, unknown> = {}) => ({
  current_price: 2.5,
  id,
  name: `${id} coin`,
  price_change_percentage_24h: change,
  symbol: id.slice(0, 3),
  total_volume: 5_000_000,
  ...extra,
})

const OK = {
  lists: {
    jobs: [listing('job1', { evidence: { listingType: 'project', source: 'superteam', title: 'Build a wallet UI' } })],
    now: NOW,
    opportunities: [
      listing('bounty1'),
      listing('hack1', { evidence: { listingType: 'hackathon', source: 'superteam', title: 'Seeker hackathon' } }),
    ],
    sdk: [
      {
        evidence: { major: 3, publishedAt: '2026-12-16T12:00:00.000Z', source: 'npm', version: '3.0.0' },
        id: 'sdk1',
        observedAt: '2026-12-16T12:00:00.000Z',
        subject: { pkg: '@solana/kit' },
        type: 'sdk_major',
      },
    ],
  },
  movers: [coin('upone', 40), coin('uptwo', 12), coin('downa', -30), coin('downb', -5)],
  trending: { data: [pool('SHACK / SOL', '12.5'), pool('ABC / USDC', '-4.2')] },
}
type Answer = { body: unknown; status: number }
let answers: Record<string, Answer>
const urls: string[] = []
const answering = jest.fn(async (url: string) => {
  urls.push(url)
  const key = url.includes('/discover') ? 'lists' : url.includes('/trending') ? 'trending' : 'movers'
  const a = answers[key]!
  return { json: async () => a.body, ok: a.status === 200, status: a.status }
})
global.fetch = answering as unknown as typeof fetch

const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')
const {
  MIN_MOVER_VOLUME_USD,
  parseDiscover,
  parseMovers,
  parseTrending,
} = require('@/features/brief/data/discover-api')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  global.fetch = answering as unknown as typeof fetch
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  urls.length = 0
  mockNavigate.mockClear()
  mockOpenURL.mockClear()
  answers = {
    lists: { body: OK.lists, status: 200 },
    movers: { body: OK.movers, status: 200 },
    trending: { body: OK.trending, status: 200 },
  }
})
afterEach(() => qc.clear())

describe('parsers', () => {
  test('trending: numbers sent as text are read, a pool with no name or address is dropped, six at most', () => {
    const many = Array.from({ length: 9 }, (_, i) => pool(`T${i} / SOL`, '1'))
    expect(parseTrending({ data: many })).toHaveLength(6)
    const [a, ...rest] = parseTrending({
      data: [
        pool('SHACK / SOL', '12.5'),
        pool('', '1'),
        { ...pool('NOADDR / SOL', '1', { address: undefined }), id: undefined },
        'junk',
        null,
      ],
    })
    expect(rest).toEqual([])
    expect(a).toEqual({
      change24h: 12.5,
      id: 'addr-SHACK / SOL',
      liquidityUsd: 250000.5,
      name: 'SHACK / SOL',
      priceUsd: 0.0421,
      token: null,
      volume24hUsd: 1200000,
    })
  })
  test('trending: an impossible fall or a price of zero is shown as missing, not as a number', () => {
    const [p] = parseTrending({ data: [pool('X / SOL', '-250', { base_token_price_usd: '0' })] })
    expect(p.change24h).toBeNull()
    expect(p.priceUsd).toBeNull()
  })
  test('trending: a wrong shape throws', () => {
    for (const bad of [null, [], {}, { data: 'x' }])
      expect(() => parseTrending(bad)).toThrow(/not in the expected shape/)
  })
  test('movers: rises and falls apart, biggest first, thin or odd coins left out, repeats once', () => {
    const m = parseMovers([
      coin('small', 10),
      coin('big', 50),
      coin('big', 99),
      coin('thin', 900, { total_volume: 10 }),
      coin('nochange', null),
      coin('flat', 0),
      coin('crash', -30),
      coin('dip', -2),
      coin('impossible', -400),
      coin('noprice', 5, { current_price: 0 }),
      coin('noname', 5, { name: '' }),
      'junk',
    ])
    // A coin with no usable price still ranks, its price shown as missing (Codex discover r1 F7 overrode the old rule
    // that left it out).
    expect(m.gainers.map((x: { id: string }) => x.id)).toEqual(['big', 'small', 'noprice'])
    expect(m.gainers[2].priceUsd).toBeNull()
    expect(m.gainers[0].change24h).toBe(50)
    expect(m.losers.map((x: { id: string }) => x.id)).toEqual(['crash', 'dip'])
  })
  test('movers: five of each at most, and a wrong shape throws', () => {
    const m = parseMovers(Array.from({ length: 20 }, (_, i) => coin(`c${i}`, i + 1)))
    expect(m.gainers).toHaveLength(5)
    expect(m.gainers[0].change24h).toBe(20)
    expect(() => parseMovers({ data: [] })).toThrow(/not in the expected shape/)
  })
  test('discover: a malformed listing is dropped, a list that is not a list is null on its own, a bad answer throws', () => {
    const d = parseDiscover({ ...OK.lists, opportunities: [listing('ok'), { id: 5 }, null] })
    expect(d.opportunities!.map((e: { id: string }) => e.id)).toEqual(['ok'])
    // Only that section fails; the others still show (adversary r3).
    expect(parseDiscover({ now: NOW, jobs: [], sdk: [] })).toEqual({
      asOf: { jobs: NOW, opportunities: NOW, sdk: NOW },
      jobs: [],
      now: NOW,
      opportunities: null,
      // Codex discover r4, 2: every answer says which lists left out a row they could not read.
      partial: [],
      sdk: [],
      unreadable: ['opportunities'],
    })
    expect(() => parseDiscover(null)).toThrow(/not in the expected shape/)
    expect(() => parseDiscover({ ...OK.lists, now: 5 })).toThrow(/not in the expected shape/)
  })
})

describe('the screen', () => {
  test('every section shows real rows, and the three requests go only to our backend', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('SHACK / SOL')).toBeTruthy()
    expect(screen.getByText('+12.5% in 24 h')).toBeTruthy()
    expect(screen.getAllByText('$1.2M traded, $250K in the pool')).toHaveLength(2)
    expect(screen.getByText('upone coin')).toBeTruthy()
    expect(screen.getByText('Listing bounty1')).toBeTruthy()
    expect(screen.getByText('Seeker hackathon')).toBeTruthy()
    expect(screen.getByText('Build a wallet UI')).toBeTruthy()
    expect(screen.getByText('Solana Kit 3.0.0')).toBeTruthy()
    expect(screen.getByText('Released 16 Dec')).toBeTruthy()
    expect(screen.getAllByText('3 days left').length).toBeGreaterThan(0)
    expect(urls.sort()).toEqual(
      [
        'https://api.example.invalid/coingecko/movers',
        'https://api.example.invalid/coingecko/trending',
        'https://api.example.invalid/discover',
      ].sort(),
    )
  })

  test('there is no search box', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await screen.findByText('SHACK / SOL')
    expect(screen.queryByPlaceholderText(/search/i)).toBeNull()
    expect(screen.queryByRole('search')).toBeNull()
  })

  test('the CoinGecko credit is a link beside Trending and beside the movers, and not beside the Superteam sections', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await screen.findByText('SHACK / SOL')
    expect(screen.getAllByText('Powered by CoinGecko API')).toHaveLength(2)
    await fireEvent.press(screen.getAllByText('Powered by CoinGecko API')[0]!)
    expect(mockOpenURL).toHaveBeenCalledWith('https://www.coingecko.com/en/api/')
    await fireEvent.press(screen.getByText('Opportunities'))
    expect(screen.queryByText('Powered by CoinGecko API')).toBeNull()
  })

  test('gainers first, losers on the other button', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await screen.findByText('upone coin')
    expect(screen.queryByText('downa coin')).toBeNull()
    await fireEvent.press(screen.getByText('Losers'))
    expect(screen.getByText('downa coin')).toBeTruthy()
    expect(screen.getByText('−30% in 24 h')).toBeTruthy()
    expect(screen.queryByText('upone coin')).toBeNull()
  })

  test('tapping an opportunity, a job or a release opens its event page; a token opens nothing', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    for (const [title, id] of [
      ['Listing bounty1', 'bounty1'],
      ['Build a wallet UI', 'job1'],
      ['Solana Kit 3.0.0', 'sdk1'],
    ]) {
      await fireEvent.press(await screen.findByText(title!))
      expect(mockNavigate).toHaveBeenLastCalledWith({ params: { id }, pathname: '/event/[id]' })
    }
    mockNavigate.mockClear()
    await fireEvent.press(screen.getByText('SHACK / SOL'))
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  test('the filter shows one group at a time', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await screen.findByText('SHACK / SOL')
    await fireEvent.press(screen.getByText('Builders'))
    expect(screen.getByText('Recent SDK versions')).toBeTruthy()
    expect(screen.queryByText('Trending')).toBeNull()
    expect(screen.queryByText('Open opportunities')).toBeNull()
    await fireEvent.press(screen.getByText('Tokens'))
    expect(screen.getByText('Trending')).toBeTruthy()
    expect(screen.queryByText('Recent SDK versions')).toBeNull()
    await fireEvent.press(screen.getByText('All'))
    expect(screen.getByText('Solana jobs')).toBeTruthy()
  })

  test('while loading each section says so', async () => {
    global.fetch = jest.fn(() => new Promise(() => {})) as unknown as typeof fetch
    await render(wrap(<BriefFeatureDiscover />))
    expect(screen.getByLabelText('Loading the trending pools')).toBeTruthy()
    expect(screen.getByLabelText('Loading the top movers')).toBeTruthy()
    expect(screen.getByLabelText('Loading the opportunities')).toBeTruthy()
    expect(screen.getByLabelText('Loading the jobs')).toBeTruthy()
    expect(screen.getByLabelText('Loading the SDK versions')).toBeTruthy()
  })

  test('a failing CoinGecko list is a clear error for that section only, and Try again asks again', async () => {
    answers.trending = { body: { error: 'upstream unavailable' }, status: 502 }
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('We could not load the trending pools')).toBeTruthy()
    expect(screen.getByText('The server answered 502 for the trending list.')).toBeTruthy()
    // the others are fine
    expect(await screen.findByText('upone coin')).toBeTruthy()
    expect(screen.getByText('Listing bounty1')).toBeTruthy()
    expect(screen.queryByText('We could not load the top movers')).toBeNull()
    // no credit for data that is not shown
    expect(screen.getAllByText('Powered by CoinGecko API')).toHaveLength(1)
    answers.trending = { body: OK.trending, status: 200 }
    await fireEvent.press(screen.getByText('Try again'))
    expect(await screen.findByText('SHACK / SOL')).toBeTruthy()
    expect(screen.queryByText('We could not load the trending pools')).toBeNull()
  })

  test('the stored listings failing is an error in all three of their sections, with the CoinGecko ones intact', async () => {
    answers.lists = { body: { error: 'internal error' }, status: 500 }
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('We could not load the opportunities')).toBeTruthy()
    expect(screen.getByText('We could not load the jobs')).toBeTruthy()
    expect(screen.getByText('We could not load the SDK versions')).toBeTruthy()
    expect(await screen.findByText('SHACK / SOL')).toBeTruthy()
  })

  test('an answer in the wrong shape is an error, not a blank section', async () => {
    answers.movers = { body: { data: [] }, status: 200 }
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('We could not load the top movers')).toBeTruthy()
    expect(screen.getByText('The movers from the server were not in the expected shape.')).toBeTruthy()
  })

  test('empty answers say so in plain words, with no credit over nothing', async () => {
    answers = {
      lists: { body: { jobs: [], now: NOW, opportunities: [], sdk: [] }, status: 200 },
      movers: { body: [], status: 200 },
      trending: { body: { data: [] }, status: 200 },
    }
    await render(wrap(<BriefFeatureDiscover />))
    expect(await screen.findByText('No trending pools came back.')).toBeTruthy()
    expect(screen.getByText('No Solana coin traded enough to rank.')).toBeTruthy()
    expect(screen.getByText('No open bounty or hackathon right now.')).toBeTruthy()
    expect(screen.getByText('No open Superteam project right now.')).toBeTruthy()
    expect(screen.getByText('No new SDK version in the last 30 days.')).toBeTruthy()
    expect(screen.queryByText('Powered by CoinGecko API')).toBeNull()
  })

  test('only rises today: the Losers button says there are none', async () => {
    answers.movers = { body: [coin('upone', 3)], status: 200 }
    await render(wrap(<BriefFeatureDiscover />))
    await screen.findByText('upone coin')
    await fireEvent.press(screen.getByText('Losers'))
    expect(screen.getByText('No Solana coin is down today.')).toBeTruthy()
  })

  test('a refresh that fails after a good answer keeps the rows and says it could not update', async () => {
    await render(wrap(<BriefFeatureDiscover />))
    await screen.findByText('SHACK / SOL')
    answers.trending = { body: {}, status: 502 }
    await qc.refetchQueries({ queryKey: ['discover', 'trending'] })
    await waitFor(() => expect(screen.getByText('We could not update the trending pools.')).toBeTruthy())
    expect(screen.getByText('SHACK / SOL')).toBeTruthy()
  })
})

// Real answers, saved 2026-12-18 from CoinGecko's free public APIs with the same parameters the backend sends:
// GeckoTerminal /networks/solana/trending_pools?duration=24h (same schema as the paid /onchain route) and
// /coins/markets?category=solana-ecosystem&per_page=100&price_change_percentage=24h.
describe('parsers on real CoinGecko answers', () => {
  const trendingBody = require('../src/features/brief/data/fixtures/solana-trending-pools.json')
  const marketsBody = require('../src/features/brief/data/fixtures/solana-ecosystem-markets.json')

  test('trending: the first six real pools, in CoinGecko order, with every figure read', () => {
    const pools = parseTrending(trendingBody)
    expect(pools).toHaveLength(6)
    expect(pools.map((p: { id: string }) => p.id)).toEqual(
      trendingBody.data.slice(0, 6).map((r: { attributes: { address: string } }) => r.attributes.address),
    )
    for (const p of pools) {
      expect(p.name).toMatch(/ \/ /)
      expect(p.priceUsd).toBeGreaterThan(0)
      expect(p.volume24hUsd).toBeGreaterThanOrEqual(0)
      expect(p.liquidityUsd).toBeGreaterThanOrEqual(0)
      expect(p.change24h).not.toBeNull()
    }
  })

  test('movers: from 100 real Solana coins, gainers rise and losers fall, biggest first, each over the volume floor', () => {
    const { gainers, losers } = parseMovers(marketsBody)
    expect(gainers.length + losers.length).toBeGreaterThan(0)
    expect(gainers.length).toBeLessThanOrEqual(5)
    expect(losers.length).toBeLessThanOrEqual(5)
    for (const m of [...gainers, ...losers]) expect(m.volume24hUsd).toBeGreaterThanOrEqual(MIN_MOVER_VOLUME_USD)
    expect(gainers.every((m: { change24h: number }) => m.change24h > 0)).toBe(true)
    expect(losers.every((m: { change24h: number }) => m.change24h < 0)).toBe(true)
    const g = gainers.map((m: { change24h: number }) => m.change24h)
    expect(g).toEqual([...g].sort((a, b) => b - a))
    const top = marketsBody
      .filter((c: { total_volume: number }) => c.total_volume >= MIN_MOVER_VOLUME_USD)
      .sort(
        (
          a: { price_change_percentage_24h_in_currency: number },
          b: { price_change_percentage_24h_in_currency: number },
        ) => b.price_change_percentage_24h_in_currency - a.price_change_percentage_24h_in_currency,
      )[0]
    expect(gainers[0]?.id).toBe(top.id)
  })
})
