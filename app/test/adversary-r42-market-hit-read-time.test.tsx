/// <reference types="jest" />
// Adversary r42 (token checker). Spec: "When the market figures could not be updated (a failed refresh, or a saved copy
// the Worker served), the verdict says the time its figures are from", and "every Worker answer, a cached one too, says
// when it was read, dated when its call to CoinGecko went out".
// The Worker answers the market route (/coingecko/token, cached 60 s) from its cache with X-Cache: HIT and X-Read-At =
// the time CoinGecko was read, up to 60 s before the phone gets it. token-api.ts reads X-Read-At for a STALE answer only
// (savedAt) and dates every other market answer by when the phone received it (market.dataUpdatedAt in Report). So when a
// later refresh fails, the banner says the figures are "from" the minute they were RECEIVED, not the minute CoinGecko
// was read: a figure up to a minute old is dated as newer than it is.
// Real saved JUP answers (jup-token.json, jup-info.json, 18 Dec 2026), unchanged. Only the headers are set here: the
// market answer is a HIT read in the last second of the previous minute, as the Worker's own cache would say.
// Run: cd app && npx jest test/adversary-r42-market-hit-read-time.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

let readAt = 0
let tokenStatus = 200
global.fetch = jest.fn(async (url: string) => {
  const route = new URL(url).pathname.replace('/coingecko/', '')
  const bodies: Record<string, unknown> = {
    search: { data: [], included: [] },
    token: require('../src/features/token/data/fixtures/jup-token.json'),
    tokeninfo: require('../src/features/token/data/fixtures/jup-info.json'),
  }
  const status = route === 'token' ? tokenStatus : bodies[route] ? 200 : 404
  const headers: Record<string, string> = {
    'x-cache': 'HIT',
    'x-read-at': String(Math.floor(readAt / 1000)),
  }
  return {
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    json: async () => (status === 200 ? bodies[route] : { error: 'busy' }),
    ok: status === 200,
    status,
  }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const { clock } = require('@/features/token/data/token-api')

test('a failed refresh dates the figures by the Worker read, not by when the phone received a cached copy', async () => {
  // Stay clear of a minute boundary, so the receipt and the later check fall in the same minute on the phone.
  if (Date.now() % 60_000 > 50_000) await new Promise((r) => setTimeout(r, 11_000))
  // The Worker's cache holds a copy read in the last second of the previous minute (59 s or less old: a valid HIT).
  readAt = Math.floor(Date.now() / 60_000) * 60_000 - 1000
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  await render(
    <QueryClientProvider client={client}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()

  // The market answer is read again and CoinGecko's budget is spent: the report stays, with its time.
  tokenStatus = 429
  await act(async () => {
    await client.refetchQueries({ queryKey: ['token-market', JUP] })
    await new Promise((r) => setTimeout(r, 100))
  })
  const banner = await screen.findByText(/^Could not update just now, so these figures are from /)
  const said = /from (.*)\.$/.exec(String((banner.props as { children: unknown }).children))![1]
  // The figures were read at `readAt` (previous minute); the receipt is in the current minute.
  expect(clock(readAt)).not.toBe(clock(Date.now()))
  expect(said).toBe(clock(readAt))
  // The wait above can take 11 s, so the test has its own time limit; CI runs Jest with the 5 s default.
}, 30_000)
