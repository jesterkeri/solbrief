/// <reference types="jest" />
// Adversary r41. Spec: "With any candle of the period missing, no line and no high are shown and the screen says part
// is missing" and "the 42 candles that had closed when the Worker read CoinGecko's answer". historyGap (r38) calls the
// newest closed candles missing only when the answer ALSO has a later candle (the open one). When the answer simply ends
// early (its newest candle is the 04:00 one, closed at 08:00; the 08:00 candle, closed at 12:00, and the open 12:00 one
// are both absent) and CoinGecko still gave 42 candles by padding with an older one, the pool that traded all week is
// described as "Not enough trading in this pool over the last 7 days": a false reason for data that is missing.
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the candles are moved in time
// so the newest is the 04:00 one. The control reads the same answer at 08:05, when 04:00 IS the newest closed candle.
// Run: cd app && npx jest test/adversary-r41-chart-ends-early-no-open-candle.test.tsx --testTimeout=60000 --maxWorkers=3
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
// The fixture's 42 candles, the newest moved to start at 04:00 on 19 Dec 2026. Nothing newer is in the answer.
const endsAt0400 = () => {
  const chart = FIX('jup-chart')
  const rows: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
  const newest = Date.parse('2026-12-19T04:00:00.000Z') / 1000
  const shift = newest - rows[rows.length - 1]![0]!
  chart.data.attributes.ohlcv_list = rows.map((r) => [r[0]! + shift, ...r.slice(1)])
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
const routes = () => ({ ...base, chart: [endsAt0400()], token: [token()], tokeninfo: [info()] }) as never

test('control: read at 08:05 the answer ending with the 04:00 candle is a whole week', async () => {
  stub(Date.parse('2026-12-19T08:05:00.000Z'), routes())
  const screen = await show()
  expect(await screen.findByText(/^Last 4-hour close \$[\d.]+, in the 4 hours from 04:00 UTC/)).toBeTruthy()
})

test('read at 12:05 the same answer lacks the 08:00 closed candle and the screen says part is missing, not "not enough trading"', async () => {
  stub(Date.parse('2026-12-19T12:05:00.000Z'), routes())
  const screen = await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  await screen.findByText('Last 7 days')
  await new Promise((r) => setTimeout(r, 300))
  expect(screen.queryByText(/^Last 4-hour close/)).toBeNull()
  expect(screen.queryByText(/Not enough trading in this pool/)).toBeNull()
  expect(
    await screen.findByText(/Part of CoinGecko's .*history for this pool is missing|history for this pool misses part/),
  ).toBeTruthy()
})
