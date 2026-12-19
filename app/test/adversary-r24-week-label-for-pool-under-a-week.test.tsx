/// <reference types="jest" />
// Adversary round 24 (token checker). Spec: "A pool with fewer days of history is described by the days it has, never
// as a week." A pool that opened 6 days and 15 hours ago has 41 four-hour candles (its first candle holds the opening,
// the newest is still open). The screen's own pool age says "Very new: opened 6 days ago", yet "Last 7 days" writes
// "7-day high" and "an average day this week", as if the pool had a full week. Real saved JUP answers
// (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the oldest candle is dropped (a pool that opened
// later has no candle before its opening) and every pool's pool_created_at is inside the new first candle.
// Run: cd app && npx jest test/adversary-r24-week-label-for-pool-under-a-week.test.tsx --testTimeout=60000 --maxWorkers=3
// Wording per Codex token r2 (7, 8): the close is dated, and the day's volume names when its 24 hours end.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

import { freshChart } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const HOUR = 3_600_000
const chart = freshChart(JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-chart.json'))))
const list: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
list.shift() // 41 candles
chart.data.attributes.ohlcv_list = list
const firstStart = list[0]![0]! * 1000
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any) => (p.attributes.pool_created_at = new Date(firstStart + HOUR).toISOString()))

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: chart, status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a pool that opened 6 days ago is not given a 7-day high and an average day this week', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(await screen.findByText(/^(Last 4-hour close \$|Not enough trading)/)).toBeTruthy()
  // Control: the screen itself says the pool is under a week old.
  expect(screen.queryAllByText(/Its oldest pool opened 6 days ago/).length).toBe(1)
  const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))
  expect(said(/7-day high/)).toEqual([])
  expect(said(/average day this week/)).toEqual([])
})
