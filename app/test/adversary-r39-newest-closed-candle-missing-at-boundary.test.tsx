/// <reference types="jest" />
// Adversary r39. Spec: "With any candle of the period missing, no line and no high are shown and the screen says part
// is missing" and "the 42 candles that had closed when the Worker read CoinGecko's answer". cutShort (r38) calls the
// newest closed candles missing only when `readAt - last.t > 2 * CANDLE_MS`. The Worker's X-Read-At is whole seconds
// and candles sit on 4-hour boundaries, so a read at exactly 12:00:00 has the 08:00 candle closed (it ended at 12:00).
// When CoinGecko's answer lacks that candle (it has 04:00 and the open 12:00 one), the newest closed candle left is
// exactly two candles before the read: not "more than" two, so cutShort is false and chartStats accepts the week. The
// screen then draws a week whose newest closed candle is missing, with its last close dated 04:00 and its volume
// "in the 24 hours to 08:00 UTC", as if that were the newest closed candle. One second later (12:00:01) the same answer
// says part of the history is missing.
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the candles are moved in time
// and the 08:00 candle is deleted; an open candle (12:00) is appended, as the Worker's 43rd. The only difference
// between the two tests is the Worker's read time: 12:00:00 against 12:00:01.
// Run: cd app && npx jest test/adversary-r39-newest-closed-candle-missing-at-boundary.test.tsx --testTimeout=60000 --maxWorkers=3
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
const boundary = Date.parse('2026-12-19T12:00:00.000Z')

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
const stub = (read: number, routes: Record<string, [unknown, number?]>) => {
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
// 41 closed candles up to 04:00 (the 08:00 one deleted) and the open one that started at 12:00.
const chartWithoutNewestClosed = () => {
  const chart = FIX('jup-chart')
  const rows: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
  const newestClosed = Date.parse('2026-12-19T08:00:00.000Z') / 1000
  const shift = newestClosed - rows[rows.length - 1]![0]!
  const moved = rows.map((r) => [r[0]! + shift, ...r.slice(1)])
  const last = moved[moved.length - 1]!
  const open = [newestClosed + 4 * 3600, last[4], last[4], last[4], last[4], 12]
  chart.data.attributes.ohlcv_list = [...moved.slice(0, -1), open]
  return chart
}
const info = () => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  return i
}
const token = () => {
  const t = FIX('jup-token')
  t.included
    .filter((p: any) => p.type === 'pool')
    .forEach((p: any) => (p.attributes.pool_created_at = '2024-03-19T03:11:43Z'))
  return t
}
const base = { holders: [{ error: 'not on plan' }, 403], search: [{ data: [], included: [] }] } as const
const routes = () => ({ ...base, chart: [chartWithoutNewestClosed()], token: [token()], tokeninfo: [info()] }) as never

test('control: read at 12:00:01, the missing newest closed candle says part of the history is missing', async () => {
  stub(boundary + 1000, routes())
  const screen = await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  await screen.findByText('Last 7 days')
  await new Promise((r) => setTimeout(r, 300))
  expect(screen.queryByText(/^Last 4-hour close/)).toBeNull()
  expect(
    await screen.findByText(/Part of CoinGecko's .*history for this pool is missing|history for this pool misses part/),
  ).toBeTruthy()
})

test('read at exactly 12:00:00, the missing newest closed candle is not drawn as a whole week', async () => {
  stub(boundary, routes())
  const screen = await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  await screen.findByText('Last 7 days')
  await new Promise((r) => setTimeout(r, 300))
  // The 08:00 candle had closed at 12:00:00 and is not in the answer: no last close dated 04:00 as the newest one.
  expect(screen.queryByText(/^Last 4-hour close/)).toBeNull()
  expect(
    await screen.findByText(/Part of CoinGecko's .*history for this pool is missing|history for this pool misses part/),
  ).toBeTruthy()
})
