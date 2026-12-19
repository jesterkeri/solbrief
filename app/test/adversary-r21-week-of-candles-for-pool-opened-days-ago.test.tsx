/// <reference types="jest" />
// Adversary round 21 (token checker). Spec: "A pool with fewer days of history is described by the days it has, never
// as a week." r10 reads the days from the candles alone. The same screen's token answer says when the top pool opened
// (pool_created_at, printed as "opened <date>" under Biggest pools). A chart of 42 candles (7 days of trading) for a
// pool that opened 2 days ago is contradictory, and the screen writes "7-day high" and "an average day this week" under
// "Last 7 days" while "Very new, opened 2 days ago" is a warning sign two sections up. Real saved JUP answers
// (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: every pool's pool_created_at is 2 days before now.
// Run: cd app && npx jest test/adversary-r21-week-of-candles-for-pool-opened-days-ago.test.tsx --testTimeout=60000 --maxWorkers=3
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
const DAY = 86_400_000
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any) => (p.attributes.pool_created_at = new Date(Date.now() - 2 * DAY).toISOString()))

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: freshChart(require('../src/features/token/data/fixtures/jup-chart.json')), status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a pool that opened 2 days ago is not given a 7-day high and an average day this week', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(await screen.findByText(/^(Last 4-hour close \$|Not enough trading)/)).toBeTruthy()
  // Control: the screen itself says the pool is two days old.
  expect(screen.queryAllByText(/Its oldest pool opened 2 days ago/).length).toBe(1)
  const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))
  expect(said(/7-day high/)).toEqual([])
  expect(said(/average day this week/)).toEqual([])
})
