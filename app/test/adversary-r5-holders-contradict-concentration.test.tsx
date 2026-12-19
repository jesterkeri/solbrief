/// <reference types="jest" />
// Adversary round 5 (token checker). Real saved JUP answers plus CoinGecko's documented top-holders example
// (docs-pippin-holders.json: #1 holds 31.0041%, #2 holds 8.7543%, re-addressed to JUP). The safety answer says the 10
// largest wallets hold 20%, but the two largest listed on the same screen hold 39.76%: one of the two is wrong, and
// the report must not pass the holder check ("Holdings are spread out", "No warning signs found") on the one that
// the screen itself contradicts. Spec: "Missing or contradictory data is 'not reported' and never counts as a pass."
// Run: cd app && npx jest test/adversary-r5-holders-contradict-concentration.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const copy = (x: unknown) => JSON.parse(JSON.stringify(x))
const info = copy(require('../src/features/token/data/fixtures/jup-info.json'))
info.data.attributes.is_honeypot = 'no'
info.data.attributes.holders.distribution_percentage.top_10 = '20'
// Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
info.data.attributes.holders.distribution_percentage.rest = String(
  100 -
    Number(info.data.attributes.holders.distribution_percentage.top_10) -
    Number(info.data.attributes.holders.distribution_percentage['11_20']) -
    Number(info.data.attributes.holders.distribution_percentage['21_40']),
)
const token = copy(require('../src/features/token/data/fixtures/jup-token.json'))
// Not a "bigger namesake": the token is listed on CoinGecko in the real answer, so the copy check passes.
const DOC_HOLDERS = require('../src/features/token/data/fixtures/docs-pippin-holders.json')

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: { error: 'not found' }, status: 404 },
  holderchart: { body: { error: 'not found' }, status: 404 },
  holders: { body: { ...DOC_HOLDERS, data: { ...DOC_HOLDERS.data, id: `solana_${JUP}` } }, status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: info, status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a top-10 share smaller than the top 2 listed beside it is not passed as "spread out"', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('31.00% · $6.16M')).toBeTruthy()
  expect(await screen.findByText(/^(No warning signs|\d+ warning signs?|Not enough data)/)).toBeTruthy()
  expect(screen.queryByText('Holdings are spread out')).toBeNull()
  expect(screen.queryByText('No warning signs found')).toBeNull()
})
