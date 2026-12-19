/// <reference types="jest" />
// Adversary round 22 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number".
// The safety details can say a token has 0 holders (a field CoinGecko did not fill, sent as 0). The Holder concentration
// check already treats that as not reported ("a share with no holder count, or with no holders at all, is not data",
// checks() in token-report.ts), but the Market table still prints "Holders 0" for a token whose own answer shows
// $2.9M in its pools and 2.3M dollars traded in 24 h: a token nobody holds cannot be traded or hold liquidity.
// Real saved JUP answers (jup-token.json, jup-info.json, 18 Dec 2026), changed only here: holders.count is 0.
// Run: cd app && npx jest test/adversary-r22-zero-holders-row.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const info = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-info.json')))
info.data.attributes.holders.count = 0

const routes: Record<string, { status: number; body?: unknown }> = {
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: info, status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a holder count of 0 is not printed in the Market table beside a token with $2.9M in its pools', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  // The check says it is not reported, as the existing rule intends.
  expect(await screen.findByText('Holder concentration')).toBeTruthy()
  expect(await screen.findByText('Liquidity, all pools')).toBeTruthy()
  // The table row's value for "Holders" is the bare text "0".
  expect(screen.queryAllByText('0').map((n) => String(n.props.children))).toEqual([])
})
