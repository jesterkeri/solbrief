/// <reference types="jest" />
// Adversary round 15 (token checker). Spec: "Last 7 days": ... "the volume of the last 24 hours", and "Real data or a
// clear error; never a made-up ... or wrongly labelled number". The chart answer is cached by the Worker for 15 minutes
// and by the phone for 15 more, and a pool whose newest candle is 3 days old (CoinGecko had no newer one) gets "Now $..."
// and "traded in the last 24 h" written about the day that ended 3 days ago. Built from the real saved JUP chart
// (jup-chart.json): only the candle times are moved, so the newest candle starts 3 days ago; prices and volumes are real.
// Run: cd app && npx jest test/adversary-r15-stale-chart.test.tsx --testTimeout=60000 --maxWorkers=3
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
const newest = Math.floor(Date.now() / 1000 / CANDLE_S) * CANDLE_S - 3 * 24 * 3600
// All 42 candles, newest first as CoinGecko sends them, the newest one 3 days old.
chart.data.attributes.ohlcv_list = chart.data.attributes.ohlcv_list.map((r: number[], i: number) => [
  newest - i * CANDLE_S,
  ...r.slice(1),
])

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: chart, status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a chart whose newest candle is 3 days old is not described as "Now" with "the last 24 h" volume', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Last 7 days')).toBeTruthy()
  // Overruled by the spec ("With any candle of the period missing ... the screen says part is missing", adversary r41):
  // a chart whose newest closed candle is days before the read is missing candles, so that text is accepted too.
  expect(await screen.findByText(/^(Last 4-hour close \$|Not enough trading|Part of CoinGecko's)/)).toBeTruthy()
  const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))
  expect(said(/^(Now \$|Last 4-hour close)/)).toEqual([])
  expect(said(/traded in the (last 24 h|24 hours to)/)).toEqual([])
})
