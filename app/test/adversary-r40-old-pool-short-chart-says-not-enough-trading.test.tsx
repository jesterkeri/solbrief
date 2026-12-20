/// <reference types="jest" />
// Adversary r40. Spec: "With any candle of the period missing, no line and no high are shown and the screen says part
// is missing", "Too little trading says so"; README (token checker, 7-day section): "the screen says part of the history
// is missing, never that the pool did not trade" and "With any candle of the week missing, the oldest ones included
// when the pool is known to have opened before the week, the line and the week's high are not shown".
// The Worker asks for 43 candles with include_empty_intervals=true, so a pool that has traded at all comes back with
// every 4-hour candle of the week, flat ones with volume 0 when it was quiet. A pool opened in March 2024 whose
// answer holds only its newest closed candles (CoinGecko's history for it is cut short) is therefore missing candles,
// not trading. chartStats returns null under MIN_CANDLES (12), so the Week writes "Not enough trading in this pool over
// the last 7 days to show a week", blaming the pool, although its own opening date says a whole week was due. With 12
// or more of the same candles the screen does say part is missing (controls).
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the chart keeps its newest n
// candles, moved in time to end with the candle that closed at 12:00 on 19 Dec (read at 12:05), an open candle
// (12:00) is appended as the Worker's last, and every pool's pool_created_at is 19 March 2024 (jup-token.json carries
// real pool dates; only that field is set).
// Run: cd app && npx jest test/adversary-r40-old-pool-short-chart-says-not-enough-trading.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))
process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const FIX = (file: string) => JSON.parse(JSON.stringify(require(`../src/features/token/data/fixtures/${file}.json`)))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const read = Date.parse('2026-12-19T12:05:00.000Z')

let qc: QueryClient
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
})
afterEach(() => qc.clear())
const show = () =>
  render(
    <QueryClientProvider client={qc}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
const stub = (routes: Record<string, [unknown, number?]>) => {
  global.fetch = jest.fn(async (u: string) => {
    const route = new URL(u).pathname.split('/').pop()!
    const [body, status = 200] = routes[route] ?? [{}, 404]
    const headers: Record<string, string> = {
      date: new Date(read).toUTCString(),
      'x-cache': 'MISS',
      'x-read-at': String(Math.floor(read / 1000)),
    }
    return {
      headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
      json: async () => body,
      ok: status >= 200 && status < 300,
      status,
    }
  }) as unknown as typeof fetch
}
// `n` closed candles ending with the one that closed at 12:00 on the 19th (it started 08:00), then the open 12:00 one.
const chart = (n: number) => {
  const c = FIX('jup-chart')
  const rows: number[][] = c.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
  const newestClosed = Date.parse('2026-12-19T08:00:00.000Z') / 1000
  const mine = rows.slice(-n)
  const shift = newestClosed - mine[mine.length - 1]![0]!
  const moved = mine.map((r) => [r[0]! + shift, ...r.slice(1)])
  const last = moved[moved.length - 1]!
  const open = [newestClosed + 4 * 3600, last[4], last[4], last[4], last[4], 12]
  c.data.attributes.ohlcv_list = [...moved, open]
  return c
}
const info = () => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  return i
}
const token = (opened: string) => {
  const t = FIX('jup-token')
  t.included.filter((p: any) => p.type === 'pool').forEach((p: any) => (p.attributes.pool_created_at = opened))
  return t
}
const base = { holders: [{ error: 'not on plan' }, 403], search: [{ data: [], included: [] }] } as const
const run = async (n: number, opened: string) => {
  stub({ ...base, chart: [chart(n)], token: [token(opened)], tokeninfo: [info()] } as never)
  const screen = await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  await screen.findByText('Last 7 days')
  await new Promise((r) => setTimeout(r, 300))
  return screen
}
const MISSING = /Part of CoinGecko's .*history for this pool is missing|history for this pool misses part/

test('control: an old pool with 12 candles (every one with volume) says part is missing', async () => {
  const screen = await run(12, '2024-03-19T03:11:43.000Z')
  expect(screen.queryByText(/Not enough trading in this pool/)).toBeNull()
  expect(await screen.findByText(MISSING)).toBeTruthy()
})

for (const n of [11, 8, 6]) {
  test(`an old pool whose answer holds only its newest ${n} closed candles says part is missing, not "not enough trading"`, async () => {
    const screen = await run(n, '2024-03-19T03:11:43.000Z')
    expect(screen.queryByText(/Not enough trading in this pool/)).toBeNull()
    expect(await screen.findByText(MISSING)).toBeTruthy()
  })
}
