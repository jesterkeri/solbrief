/// <reference types="jest" />
// Adversary round 20 (token checker). Spec: "Real data or a clear error; never a made-up, rounded-away, impossible or
// wrongly labelled number." The "Last 7 days" volume is the last 24 h of the top pool's chart candles, and the same
// screen prints that pool's own 24 h volume (Biggest pools) and the token's (Market). A pool's last 24 h cannot be a
// thousand times its own 24 h figure, nor more than all the token's pools together. r7 and r12 refuse the same kind of
// clash between the pool and token totals; the chart's volume is compared with nothing. Real saved JUP answers
// (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: every candle's volume is multiplied by 1000 (the
// chart then says about $736M in 24 h; the pool says $776.8K and the token $2.38M).
// Run: cd app && npx jest test/adversary-r20-chart-volume-over-pool.test.tsx --testTimeout=60000 --maxWorkers=3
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
const saved = freshChart(JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-chart.json'))))
const scaled = (k: number) => {
  const c = JSON.parse(JSON.stringify(saved))
  c.data.attributes.ohlcv_list = c.data.attributes.ohlcv_list.map((r: number[]) => [...r.slice(0, 5), r[5]! * k])
  return c
}

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: scaled(1), status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

const show = async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  // Wait for the week to settle: either the volume line or the "not enough trading" line.
  expect(await screen.findByText(/^(Last 4-hour close \$|Not enough trading)/)).toBeTruthy()
}
const lines = () => ({
  pool: screen.queryAllByText(/\$776\.8K traded in 24 h/).length,
  week: screen.queryAllByText(/traded in the 24 hours to /).length,
})

test('control: the real chart (about $736K in 24 h) agrees with the pool ($776.8K), and both are shown', async () => {
  await show()
  expect(lines()).toEqual({ pool: 1, week: 1 })
})

test('a pool is not shown trading $776.8K in 24 h in one place and about $736M in the last 24 h in another', async () => {
  routes.chart!.body = scaled(1000)
  await show()
  const { pool, week } = lines()
  // Either side may be dropped by a fix, but not both shown.
  expect(pool > 0 && week > 0).toBe(false)
})
