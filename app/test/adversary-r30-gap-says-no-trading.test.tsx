/// <reference types="jest" />
// Adversary round 30 (token checker). Spec: "a last day with a 4-hour candle missing has no 24-hour volume, and gaps in
// the earlier days give no average" and "never a ... wrongly labelled number". chartStats leaves volumeRatio null when a
// 4-hour candle is missing from the earlier days (the average is unknown), and the Week section writes that case with
// the line meant for a week that had NO trading: "<24 h volume> traded in the last 24 h, with no trading earlier in the
// week to compare." The pool did trade earlier in the week (the other 35 candles carry volume); one candle is just
// absent from CoinGecko's answer. The screen states something false instead of saying the average cannot be worked out.
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the chart's newest candle
// moved to the current 4 hours (freshChart), and one candle from the 3rd day back is deleted.
// Run: cd app && npx jest test/adversary-r30-gap-says-no-trading.test.tsx --testTimeout=60000 --maxWorkers=3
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
const chart = freshChart(JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-chart.json'))))
const list: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
// Oldest first: index 41 is the newest. Drop index 12 (about 5 days back, well inside "the earlier days").
chart.data.attributes.ohlcv_list = list.filter((_, i) => i !== 12)
// Control: the same week with every earlier candle (all but the newest 6) really empty, nothing missing.
const quiet = JSON.parse(JSON.stringify(chart))
quiet.data.attributes.ohlcv_list = list.map((r, i) => (i < list.length - 6 ? [r[0], r[4], r[4], r[4], r[4], 0] : r))
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
// Keep the pool old so the pool's own age does not shorten the week.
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

test('control: an earlier week that really had no trading still says so', async () => {
  routes.chart!.body = quiet
  await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(
    await screen.findByText(
      /traded in the 24 hours to \d\d:\d\d UTC, \d+ \w+, with no trading earlier in the week to compare/,
    ),
  ).toBeTruthy()
})

test('a candle missing from the earlier days is not written up as "no trading earlier in the week"', async () => {
  routes.chart!.body = chart
  await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  // The last 24 h are complete, so their volume is shown.
  expect(await screen.findByText(/traded in the 24 hours to /)).toBeTruthy()
  // The earlier days did trade: saying they had none is false.
  expect(screen.queryAllByText(/with no trading/)).toEqual([])
})
