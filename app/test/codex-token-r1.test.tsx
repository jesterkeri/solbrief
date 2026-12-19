/// <reference types="jest" />
// Regression tests for Codex's token checker review, round 1 (the screen): findings 6, 8, 12, 13 and 14, on the real
// checker screen with real saved CoinGecko answers (src/features/token/data/fixtures), changed only as each test says.
// Wording per Codex token r2 (7, 8): the close is dated, and the day's volume names when its 24 hours end.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'

import { freshChart } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const copy = (x: unknown) => JSON.parse(JSON.stringify(x))
const TOKEN = require('../src/features/token/data/fixtures/jup-token.json')
const INFO = require('../src/features/token/data/fixtures/jup-info.json')
const CHART = freshChart(copy(require('../src/features/token/data/fixtures/jup-chart.json')))

type Answer = { status: number; body?: unknown; headers?: Record<string, string> }
let routes: Record<string, Answer>
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return {
    headers: { get: (h: string) => a.headers?.[h.toLowerCase()] ?? null },
    json: async () => a.body,
    ok: a.status >= 200 && a.status < 300,
    status: a.status,
  }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const show = (start?: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={start} />
    </QueryClientProvider>,
  )

beforeEach(() => {
  routes = {
    chart: { body: copy(CHART), status: 200 },
    search: { body: { data: [], included: [] }, status: 200 },
    token: { body: TOKEN, status: 200 },
    tokeninfo: { body: INFO, status: 200 },
  }
})

test('8: figures the Worker served from its saved copy say when they were read', async () => {
  const readAt = Math.floor(Date.now() / 1000) - 280
  routes.token = { body: TOKEN, headers: { 'x-cache': 'STALE', 'x-read-at': String(readAt) }, status: 200 }
  await show(JUP)
  const from = new Date(readAt * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
  expect(
    // Reworded in adversary r29: the Worker also serves its saved copy while another read is refreshing it.
    await screen.findByText(`These figures could not be refreshed just now, so they are from ${from}.`),
  ).toBeTruthy()
  expect(screen.getByText('Try again')).toBeTruthy()
})

test('8: a saved copy with no read time is not shown as figures', async () => {
  routes.token = { body: TOKEN, headers: { 'x-cache': 'STALE' }, status: 200 }
  await show(JUP)
  // Reworded in adversary r29 (one message for every route).
  expect(await screen.findByText(/the saved copy has no time/)).toBeTruthy()
  expect(screen.queryByText('Biggest pools')).toBeNull()
})

test('12: a last close far from the price keeps the week, dated, never called the price now', async () => {
  const c = copy(CHART)
  c.data.attributes.ohlcv_list = c.data.attributes.ohlcv_list.map((r: number[]) => [
    r[0],
    ...r.slice(1, 5).map((x) => x * 10),
    r[5],
  ])
  routes.chart = { body: c, status: 200 }
  await show(JUP)
  expect(
    await screen.findByText(/^Last 4-hour close \$[\d.]+, in the 4 hours from \d\d:\d\d UTC, \d+ \w+, /),
  ).toBeTruthy()
  expect(screen.getByText(/moved sharply since, or CoinGecko's figures disagree/)).toBeTruthy()
  expect(screen.getByText(/traded in the 24 hours to /)).toBeTruthy()
  expect(screen.queryByText(/^Now \$/)).toBeNull()
})

test('6: a chart with a candle of the last day missing does not call the rest "the last 24 h"', async () => {
  const c = copy(CHART)
  const [gone] = c.data.attributes.ohlcv_list.splice(1, 1) // newest first: the second newest candle
  routes.chart = { body: c, status: 200 }
  await show(JUP)
  // Since Codex token r2 (6, 8) the gap is said in place of the line, and a day's volume names when its 24 hours
  // end. Either it says the day is incomplete, or the 24 hours it sums end before the missing candle starts.
  expect(await screen.findByText(/^Part of CoinGecko's 7-day history for this pool is missing/)).toBeTruthy()
  expect(screen.queryByText(/traded in the last 24 h/)).toBeNull()
  const line = screen.queryAllByText(/misses part of the last 24 h|traded in the 24 hours to /)
  expect(line.length).toBe(1)
  const to = /traded in the 24 hours to (\d\d):(\d\d) UTC, (\d+) (\w+)/.exec(String(line[0]!.props.children))
  if (to) {
    const year = new Date(gone[0] * 1000).getUTCFullYear()
    const end = Date.parse(`${to[3]} ${to[4]} ${year} ${to[1]}:${to[2]} UTC`)
    expect(Number.isNaN(end)).toBe(false)
    const missing = gone[0] * 1000
    expect(missing >= end - 24 * 3600_000 && missing < end).toBe(false)
  }
})

test('14: thin liquidity reads the same in the checks and in Market', async () => {
  const t = copy(TOKEN)
  t.data.attributes.total_reserve_in_usd = '49996'
  t.data.relationships.top_pools.data = []
  t.included = []
  routes.token = { body: t, status: 200 }
  await show(JUP)
  expect(await screen.findByText('Liquidity, all pools')).toBeTruthy()
  expect(screen.getByText('$49,996')).toBeTruthy()
  expect(screen.queryByText('$50.0K')).toBeNull()
})

test('13: the 2-character minimum says how to find a 1-character symbol', async () => {
  await show()
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), 'x')
  await fireEvent.press(screen.getByText('Check'))
  expect(screen.getByText(/For a 1-character symbol, search its name or paste its address\./)).toBeTruthy()
})
