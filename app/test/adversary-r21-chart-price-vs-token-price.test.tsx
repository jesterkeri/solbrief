/// <reference types="jest" />
// Adversary round 21 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number" and
// "Every answer must be about the token asked for". The report prints the token's price at the top (token answer,
// price_usd) and, in "Last 7 days", "Now <price>" from the last close of the top pool's chart. Both are the same token
// in dollars at the same moment, so they cannot differ by a factor of 1000. r20 refuses a chart volume that clashes with
// its pool; the chart's price is compared with nothing. Real saved JUP answers (jup-token.json, jup-chart.json,
// 18 Dec 2026), changed only here: every candle's open, high, low and close is multiplied by 1000 (the chart then
// says "Now $199.61"; the token's price is $0.1996).
// Run: cd app && npx jest test/adversary-r21-chart-price-vs-token-price.test.tsx --testTimeout=60000 --maxWorkers=3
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
const priced = (k: number) => {
  const c = JSON.parse(JSON.stringify(saved))
  c.data.attributes.ohlcv_list = c.data.attributes.ohlcv_list.map((r: number[]) => [
    r[0],
    ...r.slice(1, 5).map((x) => x * k),
    r[5],
  ])
  return c
}

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: priced(1), status: 200 },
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
  // "Last 4-hour close": the week shown with its last close dated, never as the price now (Codex token r1, 12).
  expect(
    await screen.findByText(/^(Now \$|Last 4-hour close \$|Not enough trading|The pool's price history)/),
  ).toBeTruthy()
}
// The dollar figure after "Now " in the 7-day line, or null when the screen does not print one.
const weekNow = (): number | null => {
  const t = screen.queryAllByText(/^Last 4-hour close \$/).map((n) => String(n.props.children))[0]
  return t ? Number(/^Last 4-hour close \$([\d,.]+)/.exec(t)![1]!.replace(/,/g, '')) : null
}

test('control: the real chart agrees with the token price ($0.1996) and both are shown', async () => {
  await show()
  expect(screen.queryAllByText('$0.1996').length).toBe(1)
  expect(weekNow()).toBeCloseTo(0.2, 1)
})

test('the screen does not print $0.1996 as the price and "Now $199.61" as the same token in the last 7 days', async () => {
  routes.chart!.body = priced(1000)
  await show()
  const top = screen.queryAllByText('$0.1996').length
  const now = weekNow()
  // Codex token r1 (12) keeps a dated close far from the price, with a line saying the two disagree. So two prices of
  // the same token 1000 times apart are never shown side by side without that line.
  const explained = screen.queryAllByText(
    /far from this close: it moved sharply since, or CoinGecko's figures disagree/,
  )
  expect(top > 0 && now !== null && Math.max(now / 0.1996, 0.1996 / now) > 3 && explained.length === 0).toBe(false)
})
