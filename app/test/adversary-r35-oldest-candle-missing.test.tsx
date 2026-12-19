/// <reference types="jest" />
// Adversary round 35 (token checker). Spec: "With any candle of the period missing, no line and no high are shown and
// the screen says part is missing." The period is the 42 four-hour candles of 7 days. chartStats.gapped only counts
// candles missing BETWEEN the first and last candle it was given, so a pool opened long ago whose OLDEST candle is
// missing (41 of 42 returned) is not gapped: `days` then rounds 6.83 days of candles up to 7 (the 1/6-day allowance),
// and the screen draws the line, rings "the 7-day high" and says "x% below its 7-day high", with no word that a candle
// is missing. The oldest candle can hold the week's peak, so the high shown is not known to be the week's high.
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the chart's newest candle
// moved to the current 4 hours (freshChart), the pool dated 2024 (an old pool, so its own age cannot explain a short
// chart), and the oldest of the 42 candles deleted.
// Run: cd app && npx jest test/adversary-r35-oldest-candle-missing.test.tsx --testTimeout=60000 --maxWorkers=3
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
// Oldest first: index 0 is the oldest. Control: all 42. Test: 41, the oldest gone.
const whole = JSON.parse(JSON.stringify(chart))
const short = JSON.parse(JSON.stringify(chart))
short.data.attributes.ohlcv_list = list.slice(1)
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any) => (p.attributes.pool_created_at = '2024-03-19T03:11:43Z'))

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: whole, status: 200 },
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

test('control: all 42 candles of an old pool give the 7-day high and its line', async () => {
  routes.chart!.body = whole
  await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(await screen.findByText(/below its 7-day high|at its 7-day high/)).toBeTruthy()
})

test('an old pool whose oldest candle is missing does not claim a 7-day high without saying a candle is missing', async () => {
  routes.chart!.body = short
  await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  // Either the week says part is missing (no line, no high), or it is described by the days it really has.
  const claimsWeekHigh = screen.queryAllByText(/(below|at) its 7-day high/).length > 0
  const saysMissing = screen.queryAllByText(/history for this pool is missing/).length > 0
  expect(claimsWeekHigh && !saysMissing).toBe(false)
})
