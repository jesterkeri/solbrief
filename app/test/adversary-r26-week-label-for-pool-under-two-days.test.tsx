/// <reference types="jest" />
// Adversary round 26 (token checker). Spec: "A pool with fewer days of history is described by the days it has" and
// "never a made-up, rounded-away, impossible or wrongly labelled number". A pool that opened about 46 hours ago has 12
// four-hour candles (2 days of line, the first holds the opening), so chartStats passes MIN_CANDLES, but its own
// age is 1 whole day, so `days` is 1. The Week section then writes "Price over 1 days", "1-day high", "CoinGecko has
// 1 days of its history" and compares the last 24 h with "an average day of the 0 days before", although it draws two
// days of candles and divides by the 6 candles before the last day. Real saved JUP answers (jup-token.json,
// jup-chart.json, 18 Dec 2026), changed only here: the chart keeps its newest 12 candles, and every pool's
// pool_created_at is 46 hours before the end of the newest candle.
// Run: cd app && npx jest test/adversary-r26-week-label-for-pool-under-two-days.test.tsx --testTimeout=60000 --maxWorkers=3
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
// Setup, not an assertion: the pool's age at the read is 46 hours plus however far the clock is into the current
// 4-hour candle, so from 2 hours in it is 2 days old and the control below failed on the clock alone (CI, 20 Dec).
// The clock is held 1 hour into the current candle; only Date is faked, so the screen's waits still run.
jest.useFakeTimers({
  doNotFake: [
    'nextTick',
    'setImmediate',
    'clearImmediate',
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'queueMicrotask',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'requestIdleCallback',
    'cancelIdleCallback',
    'hrtime',
    'performance',
  ],
  now: Math.floor(Date.now() / (4 * HOUR)) * 4 * HOUR + HOUR,
})
const chart = freshChart(JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-chart.json'))))
const list: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
chart.data.attributes.ohlcv_list = list.slice(-12)
const end = list[list.length - 1]![0]! * 1000 + 4 * HOUR
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any) => (p.attributes.pool_created_at = new Date(end - 46 * HOUR).toISOString()))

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

function allText(node: any, out: string[] = []): string[] {
  if (node == null) return out
  if (typeof node === 'string') out.push(node)
  else if (Array.isArray(node)) node.forEach((n) => allText(n, out))
  else {
    if (node.props?.accessibilityLabel) out.push(String(node.props.accessibilityLabel))
    allText(node.children, out)
  }
  return out
}

test('a pool that opened 46 hours ago is not written up as "1 days" with "0 days before"', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(await screen.findByText(/^(Last 4-hour close \$|Not enough trading)/)).toBeTruthy()
  // Control: the screen itself says the pool is a day old.
  expect(screen.queryAllByText(/Its oldest pool opened 1 day ago/).length).toBe(1)
  const text = allText(screen.toJSON())
  const bad = text.filter((t) => /\b0 days\b|\b1 days\b/.test(t))
  expect(bad).toEqual([])
})
