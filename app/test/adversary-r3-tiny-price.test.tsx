/// <reference types="jest" />
// Adversary round 3: a price below 1e-20 dollars. The token checker screen against real CoinGecko onchain answers (saved 2026-12-18 from the public onchain API,
// the same schema as the paid routes our backend proxies: src/features/token/data/fixtures). Each backend route
// is answered by URL; failures are the backend's real status codes (404 token not found, 429 busy, 502 upstream).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({
  getStringAsync: jest.fn(async () => '  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN \n'),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const FIX = {
  info: require('../src/features/token/data/fixtures/jup-info.json'),
  search: require('../src/features/token/data/fixtures/bonk-search.json'),
  token: require('../src/features/token/data/fixtures/jup-token.json'),
}

type Answer = { status: number; body?: unknown }
let routes: Record<string, Answer>
const asked: string[] = []
global.fetch = jest.fn(async (url: string) => {
  asked.push(url)
  const path = new URL(url).pathname.replace('/coingecko/', '')
  const a = routes[path] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

const show = (start?: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={start} />
    </QueryClientProvider>,
  )

beforeEach(() => {
  asked.length = 0
  routes = {
    search: { status: 200, body: FIX.search },
    token: { status: 200, body: FIX.token },
    tokeninfo: { status: 200, body: FIX.info },
  }
})

test('a token with a price of 5e-22 dollars is not shown as $0.000...0', async () => {
  const token = JSON.parse(JSON.stringify(FIX.token))
  token.data.attributes.price_usd = '0.0000000000000000000005'
  routes.token = { status: 200, body: token }
  await show(JUP)
  expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()
  // Every digit shown is a zero: the price reads as zero while the verdict and the rest treat it as a real token.
  expect(screen.queryByText(/^\$0\.0+$/)).toBeNull()
})
