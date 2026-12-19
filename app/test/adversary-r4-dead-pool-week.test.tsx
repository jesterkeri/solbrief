/// <reference types="jest" />
// Adversary round 4 (token checker). "Too little trading says so." The chart route asks for include_empty_intervals, so a
// pool nobody has traded in all week still answers 42 candles: every one flat at the last trade's price, volume 0.
// Built from the real saved JUP chart (jup-chart.json) by setting every candle to its last close with no volume.
// Run: cd app && npx jest test/adversary-r4-dead-pool-week.test.tsx --testTimeout=60000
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
const price = chart.data.attributes.ohlcv_list[0][4]
chart.data.attributes.ohlcv_list = chart.data.attributes.ohlcv_list.map((r: number[]) => [
  r[0],
  price,
  price,
  price,
  price,
  0,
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

test('a pool with no trading all week says there is too little trading, not "Now $x, at its 7-day high"', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Last 7 days')).toBeTruthy()
  expect(await screen.findByText(/^(Last 4-hour close \$|Not enough trading)/)).toBeTruthy()
  expect(screen.queryByText(/^(Now \$|Last 4-hour close)/)).toBeNull()
  expect(screen.getByText(/Not enough trading/)).toBeTruthy()
})
