/// <reference types="jest" />
// Regression tests for Codex's token checker review, round 3: blocking findings 1, 2, 4 and 5 on the real screen, with
// real saved CoinGecko answers (src/features/token/data/fixtures), changed only as each test says. Finding 3 is in
// src/features/token/data/codex-token-r3-copy-two-searches.test.ts, and finding 1's retry case in
// codex-token-r2.test.tsx. Each fails on b461cfb.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))
process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const FIX = (file: string) => JSON.parse(JSON.stringify(require(`../src/features/token/data/fixtures/${file}.json`)))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const HOUR = 3_600_000
// 12:00 UTC: a 4-hour candle boundary.
const now = Date.parse('2026-12-19T12:00:00.000Z')

let qc: QueryClient
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
})
afterEach(() => qc.clear())
const show = (start?: string) =>
  render(
    <QueryClientProvider client={qc}>
      <TokenFeatureCheck start={start} />
    </QueryClientProvider>,
  )
// Each route answers [body, status, x-cache, x-read-at in ms]; the Date header is `at` (default `now`), so the screen's
// clock is the answers' clock.
type Route = [unknown, number?, string?, number?]
const stub = (routes: Record<string, Route>, at = now) => {
  global.fetch = jest.fn(async (u: string) => {
    const route = new URL(u).pathname.split('/').pop()!
    const [body, status = 200, cache = 'MISS', readAt] = routes[route] ?? [{}, 404]
    const headers: Record<string, string | undefined> = {
      date: new Date(at).toUTCString(),
      'x-cache': cache,
      'x-read-at': readAt === undefined ? undefined : String(Math.floor(readAt / 1000)),
    }
    return {
      headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
      json: async () => body,
      ok: status >= 200 && status < 300,
      status,
    }
  }) as unknown as typeof fetch
}
// The saved week (42 candles), moved so its newest candle starts at `newest`.
const chartEnding = (newest: number) => {
  const chart = FIX('jup-chart')
  const rows = chart.data.attributes.ohlcv_list
  const end = Math.max(...rows.map((x: number[]) => x[0]))
  for (const x of rows) x[0] += newest / 1000 - end
  return chart
}
// The real JUP safety details with the honeypot check answered and holder shares that add up and pass.
const cleanInfo = () => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  i.data.attributes.holders.distribution_percentage = { '11_20': 15, '21_40': 20, rest: 45, top_10: 20 }
  return i
}
// CoinGecko's documented holder history (2 days), re-addressed to this token, its newest day the day of `now`.
const holderChart = () => {
  const h = FIX('docs-pippin-holderchart')
  h.meta.token.address = JUP
  const list: [string, number][] = h.data.attributes.token_holders_list
  const newest = Math.max(...list.map((r) => Date.parse(r[0])))
  const today = Math.floor(now / 86_400_000) * 86_400_000
  h.data.attributes.token_holders_list = list.map(([t, n]) => [
    new Date(Date.parse(t) + today - newest).toISOString(),
    n,
  ])
  return h
}
const noSearch: Route = [{ data: [], included: [] }]
const notOnPlan: Route = [{ error: 'not on plan' }, 403]

test('1: top holders that did not load leave the holder check not reported, never an all-clear', async () => {
  stub({ holders: [{}, 502], search: noSearch, token: [FIX('jup-token')], tokeninfo: [cleanInfo()] })
  const screen = await show(JUP)
  expect(await screen.findByText('The top holders did not load')).toBeTruthy()
  expect(await screen.findByText('No warning signs, 1 check not reported')).toBeTruthy()
  expect(
    screen.getByText(/^The top holders did not load, so CoinGecko’s top-10 share could not be checked/),
  ).toBeTruthy()
  expect(screen.queryByText('No warning signs found')).toBeNull()
})

test('control: top holders the plan leaves out keep the all-clear (nothing was read to disagree)', async () => {
  stub({ holders: notOnPlan, search: noSearch, token: [FIX('jup-token')], tokeninfo: [cleanInfo()] })
  const screen = await show(JUP)
  expect(await screen.findByText('No warning signs found')).toBeTruthy()
})

test('2: a failed market refresh dates the verdict, never "No warning signs found" from earlier figures', async () => {
  const f = FIX('jup-token')
  stub({ holders: notOnPlan, search: noSearch, token: [f], tokeninfo: [cleanInfo()] })
  const screen = await show(JUP)
  await screen.findByText('No warning signs found')
  stub({ holders: notOnPlan, search: noSearch, token: [{}, 502], tokeninfo: [cleanInfo()] })
  await act(async () => {
    await qc.invalidateQueries({ queryKey: ['token-market', JUP] })
  })
  expect(await screen.findByText(/^Could not update just now, so these figures are from /)).toBeTruthy()
  expect(await screen.findByText(/^No warning signs as of /)).toBeTruthy()
  expect(screen.getByText(/could not be updated, so liquidity and trading now are not known/)).toBeTruthy()
  expect(screen.queryByText('No warning signs found')).toBeNull()
  expect(screen.queryByText(/what CoinGecko’s data shows right now/)).toBeNull()
})

test('4: a candle that started at 12:00 is still open at 12:00, so it is not the last 4-hour close', async () => {
  stub({
    chart: [chartEnding(now)],
    holders: notOnPlan,
    search: noSearch,
    token: [FIX('jup-token')],
    tokeninfo: [cleanInfo()],
  })
  const screen = await show(JUP)
  expect(await screen.findByText(/^Last 4-hour close \$[\d.]+, in the 4 hours from 08:00 UTC/)).toBeTruthy()
  expect(screen.queryByText(/in the 4 hours from 12:00 UTC/)).toBeNull()
  expect(screen.queryByText(/traded in the 24 hours to 16:00 UTC/)).toBeNull()
})

test('4: a saved answer read at 11:52 and served at 12:02 judges its candles at 11:52', async () => {
  // The newest candle started at 08:00: open when the Worker read the answer at 11:52, closed by the time it arrived.
  stub(
    {
      chart: [chartEnding(now - 4 * HOUR), 200, 'HIT', now - 8 * 60_000],
      holders: notOnPlan,
      search: noSearch,
      token: [FIX('jup-token')],
      tokeninfo: [cleanInfo()],
    },
    now + 2 * 60_000,
  )
  const screen = await show(JUP)
  expect(await screen.findByText(/^Last 4-hour close \$[\d.]+, in the 4 hours from 04:00 UTC/)).toBeTruthy()
  expect(screen.queryByText(/in the 4 hours from 08:00 UTC/)).toBeNull()
  expect(screen.getByText(/traded in the 24 hours to 08:00 UTC/)).toBeTruthy()
  expect(screen.queryByText(/traded in the 24 hours to 12:00 UTC/)).toBeNull()
})

test('5: a holder history ending on 25 holders, when the same token’s shares need at least 41, shows no trend', async () => {
  const info = cleanInfo()
  // The summary gives no holder count; its shares (45% past the 40th wallet) still need at least 41 holders.
  info.data.attributes.holders.count = null
  const history = holderChart()
  const points = history.data.attributes.token_holders_list
  points[0][1] = 24
  points[points.length - 1][1] = 25
  stub({
    holderchart: [history],
    holders: notOnPlan,
    search: noSearch,
    token: [FIX('jup-token')],
    tokeninfo: [info],
  })
  const screen = await show(JUP)
  expect(
    await screen.findByText('CoinGecko’s holder history disagrees with its own holder shares, so no trend is shown.'),
  ).toBeTruthy()
  expect(screen.queryByText(/^25 holders/)).toBeNull()
})

test('control: the same history ending on 52,865 holders shows its trend', async () => {
  const info = cleanInfo()
  info.data.attributes.holders.count = null
  stub({
    holderchart: [holderChart()],
    holders: notOnPlan,
    search: noSearch,
    token: [FIX('jup-token')],
    tokeninfo: [info],
  })
  const screen = await show(JUP)
  expect(await screen.findByText(/^52,865 holders, up /)).toBeTruthy()
})
