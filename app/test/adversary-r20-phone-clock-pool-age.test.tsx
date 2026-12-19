/// <reference types="jest" />
// Adversary round 20 (token checker). Spec: "Real data or a clear error; never a made-up, rounded-away, impossible or
// wrongly labelled number", and the verdict "never counts [missing or contradictory data] as a pass". Pool age is
// counted from the phone's clock (market.dataUpdatedAt = Date.now() on the phone), not from the server's time. The
// prices feature already refuses that: it reads the response's Date header (adversary-prices-r4-clock-back.test.tsx,
// "whatever the phone's clock says"). Here every pool of the real saved JUP answer (jup-token.json) opened exactly one
// day before the server's true time, and the server says so in its Date header; the phone's clock is 10 days ahead.
// The screen tells the person "opened 11 days ago" and passes it as "Has some history", for a token one day old.
// Run: cd app && npx jest test/adversary-r20-phone-clock-pool-age.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const DAY = 86_400_000
const realNow = Date.now.bind(Date)
const trueNow = realNow()

const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any) => (p.attributes.pool_created_at = new Date(trueNow - DAY).toISOString()))

const routes: Record<string, { status: number; body?: unknown }> = {
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return {
    // The server's real time, as every HTTP response carries it.
    headers: { get: (h: string) => (h.toLowerCase() === 'date' ? new Date(trueNow).toUTCString() : null) },
    json: async () => a.body,
    ok: a.status >= 200 && a.status < 300,
    status: a.status,
  }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

const show = async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  // The age row says something, whichever it is.
  expect(await screen.findByText(/^(Very new|Has some history)$/)).toBeTruthy()
}
afterEach(() => jest.restoreAllMocks())

test('control: with a right clock a pool opened one day ago is "Very new"', async () => {
  await show()
  expect(screen.queryAllByText('Very new')).toHaveLength(1)
})

test('a pool opened one day ago (server time) is not called 11 days old because the phone clock is 10 days ahead', async () => {
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + 10 * DAY)
  await show()
  const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))
  expect(said(/opened 11 days ago/)).toEqual([])
  expect(screen.queryAllByText('Very new')).toHaveLength(1)
})
