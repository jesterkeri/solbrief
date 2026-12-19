/// <reference types="jest" />
// Adversary round 5 (token checker). Real saved JUP answers, changed only where each test says so: a rugged token whose
// price is $0.000063 after being $0.21, and whose 24 h move is -99.96%. The price is still above zero, so no number on
// the screen may say the loss is 100%.
// Run: cd app && npx jest test/adversary-r5-rounded-to-total-loss.test.tsx --testTimeout=60000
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
const copy = (x: unknown) => JSON.parse(JSON.stringify(x))
const token = copy(require('../src/features/token/data/fixtures/jup-token.json'))
for (const p of token.included) if (p.type === 'pool') p.attributes.price_change_percentage.h24 = '-99.96'
// The token's own price is the rugged one too (fixture fix, adversary r21: the chart's last close and the token's price
// are checked against each other).
token.data.attributes.price_usd = '0.000063'
const chart = freshChart(require('../src/features/token/data/fixtures/jup-chart.json'))
// The newest candle (the list is newest first): 0.2112 high a week ago, now 0.000063.
chart.data.attributes.ohlcv_list[0] = [chart.data.attributes.ohlcv_list[0][0], 0.00006, 0.0001, 0.00005, 0.000063, 5000]

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: chart, status: 200 },
  holderchart: { body: { error: 'not on plan' }, status: 403 },
  holders: { body: { error: 'not on plan' }, status: 403 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: copy(require('../src/features/token/data/fixtures/jup-info.json')), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a price still above zero is never said to be 100.0% down, in the week line or the 24 h move', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(
    await screen.findByText(
      /^Last 4-hour close \$0\.00006300, in the 4 hours from [^,]+, [^,]+, .*below its 7-day high/,
    ),
  ).toBeTruthy()
  expect(await screen.findByText(/^[+-][0-9.]+% in 24 h$/)).toBeTruthy()
  expect(screen.queryByText(/100\.0% below/)).toBeNull()
  expect(screen.queryByText(/^-100\.0% in 24 h/)).toBeNull()
})
