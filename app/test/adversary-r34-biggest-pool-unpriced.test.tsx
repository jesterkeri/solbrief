/// <reference types="jest" />
// Adversary round 34 (token checker). Spec: "When the token answer leaves out one of its top pools, the biggest pool
// is not known: no 24 h move and no history", and "never a ... wrongly labelled number". The biggest pool of the answer
// (C8Gr..., $1.35M) has no reserve_in_usd. The screen then calls the next pool by reserve (C1Mg..., $397K) "its biggest
// pool": it prints that pool's -0.2% beside the price as the token's 24 h change and asks for the price history of
// that pool (the 7-day high and "Last 4-hour close" are then another pool's).
// Real saved answers (jup-token.json, jup-info.json, jup-chart.json, 18 Dec 2026), changed only where noted: the
// biggest pool has no reserve_in_usd; the chart's newest candle moved to the current 4 hours (freshChart).
// Run: cd app && npx jest test/adversary-r34-biggest-pool-unpriced.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

import { freshChart } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const BIGGEST = 'C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg'
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
const big = token.included.find((p: any) => p.type === 'pool' && p.attributes.address === BIGGEST)
delete big.attributes.reserve_in_usd

const asked: string[] = []
const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: freshChart(require('../src/features/token/data/fixtures/jup-chart.json')), status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  asked.push(url)
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test("a pool that is not the biggest is not charted as its biggest pool, and its move is not the token's 24 h change", async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Last 7 days')).toBeTruthy()
  expect(await screen.findByText('Market')).toBeTruthy()
  // -0.2% is the real second pool's figure; the unpriced biggest pool's own is +0.26%, so only that or none may show.
  const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))
  expect(said(/^[+-]?[\d.]+% in 24 h$/).filter((t) => t !== '+0.3% in 24 h')).toEqual([])
  const chartPools = asked.filter((u) => u.includes('/coingecko/chart')).map((u) => new URL(u).searchParams.get('pool'))
  expect(chartPools.filter((p) => p !== BIGGEST)).toEqual([])
})
