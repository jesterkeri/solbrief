/// <reference types="jest" />
// Adversary round 4 (token checker). Real saved JUP answers, with one change: the safety answer says 15 holders whose top
// 10 hold 20%. That cannot be: the 5 other holders would hold 80% between them, each more than any of the top 10.
// Run: cd app && npx jest test/adversary-r4-impossible-holders.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const info = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-info.json')))
info.data.attributes.is_honeypot = 'no'
info.data.attributes.holders.count = 15
info.data.attributes.holders.distribution_percentage.top_10 = '20'
// Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
info.data.attributes.holders.distribution_percentage.rest = String(
  100 -
    Number(info.data.attributes.holders.distribution_percentage.top_10) -
    Number(info.data.attributes.holders.distribution_percentage['11_20']) -
    Number(info.data.attributes.holders.distribution_percentage['21_40']),
)
const token = require('../src/features/token/data/fixtures/jup-token.json')

const routes: Record<string, { status: number; body?: unknown }> = {
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: info, status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('an impossible holder split is not shown as "Holdings are spread out" under "No warning signs found"', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('No one can mint more')).toBeTruthy()
  expect(await screen.findByText(/^(No warning signs|\d+ warning signs?|Not enough data)/)).toBeTruthy()
  expect(screen.queryByText('Holdings are spread out')).toBeNull()
  expect(screen.queryByText('No warning signs found')).toBeNull()
})
