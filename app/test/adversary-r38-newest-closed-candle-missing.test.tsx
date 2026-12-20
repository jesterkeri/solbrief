/// <reference types="jest" />
// Adversary r38. Spec: "With any candle of the period missing, no line and no high are shown and the screen says part
// is missing." and "Too little trading says so". The Worker now asks for 43 candles and the app leaves the open one out
// (closedWeek). When CoinGecko's answer lacks the NEWEST CLOSED candle (it has the 12:00 one still open and the 04:00 one,
// but not the 08:00 one), the newest closed candle left is more than two candles before the read, so chartStats returns
// null and the screen says "Not enough trading in this pool over the last 7 days": a false reason for a pool that traded
// all week (adversary r30 made the same rule for a gap in the earlier days). Before the open candle was dropped, this
// gap was a gap and said so.
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the candles are moved in time
// and the 08:00 candle is deleted; an open candle (12:00) is appended, as the Worker's 43rd.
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
// 42 closed candles ending with the one that started at 08:00 (closed at 12:00) and the open one that started at 12:00.
const week = (dropNewestClosed: boolean) => {
  const chart = FIX('jup-chart')
  const rows: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
  const newestClosed = Date.parse('2026-12-19T08:00:00.000Z') / 1000
  const shift = newestClosed - rows[rows.length - 1]![0]!
  const moved = rows.map((r) => [r[0]! + shift, ...r.slice(1)])
  const last = moved[moved.length - 1]!
  const open = [newestClosed + 4 * 3600, last[4], last[4], last[4], last[4], 12]
  chart.data.attributes.ohlcv_list = [...(dropNewestClosed ? moved.slice(0, -1) : moved), open]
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

test('control: the whole week with the open candle on the end shows the week', async () => {
  stub({ ...base, chart: [week(false)], token: [token()], tokeninfo: [info()] } as never)
  const screen = await show()
  expect(await screen.findByText(/^Last 4-hour close \$[\d.]+, in the 4 hours from 08:00 UTC/)).toBeTruthy()
})

test('the newest closed candle missing from the answer says part of the history is missing, not "not enough trading"', async () => {
  stub({ ...base, chart: [week(true)], token: [token()], tokeninfo: [info()] } as never)
  const screen = await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  await screen.findByText('Last 7 days')
  await new Promise((r) => setTimeout(r, 300))
  expect(screen.queryByText(/Not enough trading in this pool/)).toBeNull()
  expect(
    await screen.findByText(/Part of CoinGecko's .*history for this pool is missing|history for this pool misses part/),
  ).toBeTruthy()
})
