/// <reference types="jest" />
// Adversary round 10 (token checker). "Last 7 days": a line of 4-hour closes from the token's top pool (42 candles).
// A pool opened 3 days ago can only answer the candles since it opened (include_empty_intervals fills gaps, not the
// time before the pool existed), so the answer has 18 candles, not 42. The screen then writes "below its 7-day high"
// and "an average day this week" about 3 days of data. Built from the real saved JUP chart (jup-chart.json): only the
// candle times are moved, so the 18 newest candles end now and are evenly spaced; prices and volumes are the real ones.
// Run: cd app && npx jest test/adversary-r10-young-pool-week.test.tsx --testTimeout=60000
// Wording per Codex token r2 (7, 8): the close is dated, and the day's volume names when its 24 hours end.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const chart = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-chart.json')))
const CANDLE_S = 4 * 3600
const newest = Math.floor(Date.now() / 1000 / CANDLE_S) * CANDLE_S
// 18 candles = 3 days, newest first as CoinGecko sends them.
chart.data.attributes.ohlcv_list = chart.data.attributes.ohlcv_list
  .slice(0, 18)
  .map((r: number[], i: number) => [newest - i * CANDLE_S, ...r.slice(1)])

// The token answer says the same: its biggest pool opened with its first candle. The saved answer dates it 2024, and
// an old pool with only 3 days of candles is missing history, not young (adversary r36).
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
const biggest = token.included.reduce((a: any, b: any) =>
  Number(b.attributes.reserve_in_usd) > Number(a.attributes.reserve_in_usd) ? b : a,
)
biggest.attributes.pool_created_at = new Date((newest - 17 * CANDLE_S) * 1000).toISOString()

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

test('3 days of candles are not written up as a 7-day high and an average day of the week', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Last 7 days')).toBeTruthy()
  expect(await screen.findByText(/^(Last 4-hour close \$|Not enough trading)/)).toBeTruthy()
  // Either "not enough" or a figure that says how many days it covers: never "7-day" / "this week" for 3 days.
  const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))
  expect(said(/7-day high/)).toEqual([])
  expect(said(/average day this week/)).toEqual([])
})
