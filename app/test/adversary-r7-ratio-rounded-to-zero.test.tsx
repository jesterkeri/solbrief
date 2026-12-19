/// <reference types="jest" />
// Adversary round 7 (token checker). Real saved JUP chart (jup-chart.json, 42 candles, newest first), changed only where
// the test says so: the newest 6 candles (the last 24 hours) trade $0.01 each, the 36 before keep their real volume
// (about $100K a candle). The volume line then divides $0.06 by an average day of about $600K and prints the ratio
// with one decimal: "0.0× an average day". A positive volume is not shown as zero times the average (compare the
// "-99.95% is not shown as -100.0%" fix of r5 and the "$0.40 is not $0" fix of r4).
// Run: cd app && npx jest test/adversary-r7-ratio-rounded-to-zero.test.tsx --testTimeout=60000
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
const chart = freshChart(require('../src/features/token/data/fixtures/jup-chart.json'))
const list: number[][] = chart.data.attributes.ohlcv_list
list.sort((a, b) => b[0]! - a[0]!)
list.slice(0, 6).forEach((r) => {
  r[5] = 0.01
})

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

test('$0.06 in a day against an average day of $600K is not "0.0× an average day"', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/traded in the 24 hours to /)).toBeTruthy()
  expect(screen.queryByText(/ 0\.0× an average day/)).toBeNull()
})
