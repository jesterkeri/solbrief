/// <reference types="jest" />
// Adversary round 36 (token checker). Spec: "With any candle of the period missing, no line and no high are shown and
// the screen says part is missing. ... A pool with fewer days of history is described by the days it has, never as a
// week." Round 35 made a pool opened long ago whose single OLDEST candle is missing (41 of 42) say part is missing,
// because the pool is old enough to have it. chartStats still does that only for a shortfall of ONE candle (`short`
// is span < rounded, and the 1/6-day allowance covers just one candle). With two or more of the oldest candles
// missing, `days` drops to 6 (or fewer), `short` is false, `gapped` is false: the screen draws the line, rings "the
// 6-day high" and says "x% below its 6-day high ... CoinGecko has 6 days of its history", for a pool whose own opening
// date (2024) says it has months of history. The missing oldest candles can hold the week's peak, so that high is not
// the period's high, and the pool is not "a pool with fewer days of history".
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the chart's newest candle
// moved to the current 4 hours (freshChart), the pool dated 2024 (so its own age cannot explain a short chart), and
// the 2 (or 6) oldest of the 42 candles deleted.
// Run: cd app && npx jest test/adversary-r36-old-pool-several-oldest-candles-missing.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

import { freshChart } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const chart = freshChart(JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-chart.json'))))
const list: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
const without = (oldest: number) => {
  const c = JSON.parse(JSON.stringify(chart))
  c.data.attributes.ohlcv_list = list.slice(oldest)
  return c
}
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any) => (p.attributes.pool_created_at = '2024-03-19T03:11:43Z'))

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

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )

test('control: all 42 candles of an old pool give the 7-day high', async () => {
  routes.chart!.body = chart
  await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(await screen.findByText(/below its 7-day high|at its 7-day high/)).toBeTruthy()
})

test.each([2, 6])(
  'an old pool with its %i oldest candles missing does not claim a high of the days left without saying a candle is missing',
  async (oldest) => {
    routes.chart!.body = without(oldest)
    await show()
    expect(await screen.findByText('Biggest pools')).toBeTruthy()
    const claimsHigh = screen.queryAllByText(/(below|at) its \d-day high/).length > 0
    const saysMissing = screen.queryAllByText(/history for this pool is missing/).length > 0
    expect(claimsHigh && !saysMissing).toBe(false)
  },
)
