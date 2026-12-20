/// <reference types="jest" />
// Adversary round 27 (token checker). Spec: "A pool with fewer days of history is described by the days it has, never
// as a week." The chart's age is counted to the END of the newest 4-hour candle (token-report.ts chartStats), but that
// candle is still open: up to 4 hours of it lie in the future. A pool that opened 6 days 21 hours ago (exactly at its
// oldest candle's start, 1 hour into the newest candle) has 6 whole days of history. The screen's own pool age says
// "Very new: opened 6 days ago", yet "Last 7 days" writes "7-day high" and "an average day this week".
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: every pool's
// pool_created_at is the start of the oldest candle, and the clock is fixed 1 hour into the newest candle.
// Run: cd app && npx jest test/adversary-r27-week-label-pool-opened-in-open-candle.test.tsx --testTimeout=60000 --maxWorkers=3
// Wording per Codex token r2 (7, 8): the close is dated, and the day's volume names when its 24 hours end.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

import { freshChart } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

// Only the clock is fixed (timers stay real), one hour into a 4-hour candle, so the result never depends on when it runs.
const HOUR = 3_600_000
jest.useFakeTimers({
  doNotFake: [
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'setImmediate',
    'clearImmediate',
    'nextTick',
    'queueMicrotask',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'requestIdleCallback',
    'cancelIdleCallback',
    'performance',
    'hrtime',
  ],
  now: Math.floor(Date.now() / (4 * HOUR)) * 4 * HOUR + HOUR,
})

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const chart = freshChart(JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-chart.json'))))
const list: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
// Setup per Codex token r3 (4): freshChart now makes the saved newest candle the last closed one; this story needs it
// to be the open one, as before, so the candles move 4 hours later.
for (const r of list) r[0]! += 4 * 3600
const firstStart = list[0]![0]! * 1000
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any) => (p.attributes.pool_created_at = new Date(firstStart).toISOString()))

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

test('a pool that opened 6 days 21 hours ago is not given a 7-day high and an average day this week', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(await screen.findByText(/^(Last 4-hour close \$|Not enough trading)/)).toBeTruthy()
  // Control: the screen itself says the pool is under a week old (165 hours).
  expect(screen.queryAllByText(/Its oldest pool opened 6 days ago/).length).toBe(1)
  const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))
  expect(said(/7-day high/)).toEqual([])
  expect(said(/average day this week/)).toEqual([])
})
