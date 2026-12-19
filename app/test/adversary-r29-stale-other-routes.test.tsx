/// <reference types="jest" />
// Token checker, adversary round 29. Spec: "Figures the Worker serves from its saved copy (STALE) say the time they were
// read." The Worker marks every proxied route STALE with X-Read-At (backend/src/proxy.ts refresh(), any route), but the
// phone reads that time for the market answer only (token-api.ts useTokenMarket). The safety details (mint, freeze,
// honeypot; saved up to 20 minutes), the price history and the top holders are shown as if they had just been read.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

import { freshChart, freshHolderChart, infoCounting } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const copy = (x: unknown) => JSON.parse(JSON.stringify(x))
const TOKEN = require('../src/features/token/data/fixtures/jup-token.json')
const INFO = infoCounting(require('../src/features/token/data/fixtures/jup-info.json'), 1000)
const CHART = freshChart(copy(require('../src/features/token/data/fixtures/jup-chart.json')))
const HOLDERS = copy(require('../src/features/token/data/fixtures/docs-pippin-holders.json'))
const HOLDERCHART = freshHolderChart(require('../src/features/token/data/fixtures/docs-pippin-holderchart.json'), JUP)
HOLDERS.data.id = `solana_${JUP}`

type Answer = { status: number; body?: unknown; headers?: Record<string, string> }
let routes: Record<string, Answer>
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return {
    headers: { get: (h: string) => a.headers?.[h.toLowerCase()] ?? null },
    json: async () => a.body,
    ok: a.status >= 200 && a.status < 300,
    status: a.status,
  }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const show = (start?: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={start} />
    </QueryClientProvider>,
  )

beforeEach(() => {
  routes = {
    chart: { body: copy(CHART), status: 200 },
    holderchart: { body: copy(HOLDERCHART), status: 200 },
    holders: { body: copy(HOLDERS), status: 200 },
    search: { body: { data: [], included: [] }, status: 200 },
    token: { body: TOKEN, status: 200 },
    tokeninfo: { body: INFO, status: 200 },
  }
})

// Fourteen minutes old: inside what the Worker serves as STALE for these routes (their lifetime plus 5 minutes).
const readAt = () => Math.floor(Date.now() / 1000) - 14 * 60
const stale = (at: number) => ({ 'x-cache': 'STALE', 'x-read-at': String(at) })
// The time as the screen writes it for the market answer ("02:05 PM"), or in 24-hour form.
const timeText = (at: number) => {
  const d = new Date(at * 1000)
  const twelve = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  return new RegExp(`${twelve.replace(/\s/g, '\\s')}|${h}:${m}`)
}

for (const route of ['token', 'tokeninfo', 'chart', 'holders', 'holderchart'] as const) {
  test(`${route === 'token' ? '(control, already handled) ' : ''}a ${route} answer served from the Worker's saved copy says when it was read`, async () => {
    const at = readAt()
    routes[route] = { ...routes[route]!, headers: stale(at) }
    await show(JUP)
    // The rest of the report is up (verdict, week, holders settled).
    expect(await screen.findByText('Biggest pools')).toBeTruthy()
    await screen.findByText(/What the data shows/)
    await new Promise((r) => setTimeout(r, 300))
    expect(screen.queryAllByText(timeText(at)).length).toBeGreaterThan(0)
  })
}
