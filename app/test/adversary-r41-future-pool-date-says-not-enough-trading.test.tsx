/// <reference types="jest" />
// Adversary r41. Spec: "Too little trading says so" and "never a made-up, rounded-away, impossible or wrongly labelled
// number"; adversary r8 settled that a pool date after the moment the answer was read is impossible and is ignored
// (pool age "not reported", no "opened 2099" line). The week still trusts it: sincePoolOpened drops every candle that
// ended before the pool's "opening", so a pool whose date is wrong (here 2099) loses its whole chart, and the screen says
// "Not enough trading in this pool over the last 7 days" about a pool whose 42 closed candles all carry volume.
// Real saved JUP answers (jup-token.json, jup-chart.json, 18 Dec 2026), changed only here: the candles are moved in time
// (newest closed candle 08:00, plus the open 12:00 one) and the pools' pool_created_at is set. The control has an old,
// possible date and shows the week.
// Run: cd app && npx jest test/adversary-r41-future-pool-date-says-not-enough-trading.test.tsx --testTimeout=60000 --maxWorkers=3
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
const week = () => {
  const chart = FIX('jup-chart')
  const rows: number[][] = chart.data.attributes.ohlcv_list.sort((a: number[], b: number[]) => a[0]! - b[0]!)
  const newestClosed = Date.parse('2026-12-19T08:00:00.000Z') / 1000
  const shift = newestClosed - rows[rows.length - 1]![0]!
  const moved = rows.map((r) => [r[0]! + shift, ...r.slice(1)])
  const last = moved[moved.length - 1]!
  chart.data.attributes.ohlcv_list = [...moved, [newestClosed + 4 * 3600, last[4], last[4], last[4], last[4], 12]]
  return chart
}
const info = () => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  return i
}
const token = (createdAt: string) => {
  const t = FIX('jup-token')
  t.included.filter((p: any) => p.type === 'pool').forEach((p: any) => (p.attributes.pool_created_at = createdAt))
  return t
}
const base = { holders: [{ error: 'not on plan' }, 403], search: [{ data: [], included: [] }] } as const

test('control: a possible, old pool date shows the week', async () => {
  stub({ ...base, chart: [week()], token: [token('2024-03-19T03:11:43Z')], tokeninfo: [info()] } as never)
  const screen = await show()
  expect(await screen.findByText(/^Last 4-hour close \$[\d.]+, in the 4 hours from 08:00 UTC/)).toBeTruthy()
})

test('an impossible pool date (2099) does not turn a week of traded candles into "not enough trading"', async () => {
  stub({ ...base, chart: [week()], token: [token('2099-01-01T00:00:00Z')], tokeninfo: [info()] } as never)
  const screen = await show()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  await screen.findByText('Last 7 days')
  await new Promise((r) => setTimeout(r, 300))
  expect(screen.queryByText(/Not enough trading in this pool/)).toBeNull()
})
