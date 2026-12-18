/// <reference types="jest" />
// Adversary round 6 (token checker). Real saved JUP answers (jup-token.json), changed only where the test says so: the
// biggest pool's 24 h price change is "-100" (its price fell to zero) while the token's own price_usd stays above zero.
// The screen must not print "100.0% down" beside a price above zero (the r5 fix covers -99.95 to -99.99 only).
// Run: cd app && npx jest test/adversary-r6-minus-100.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
for (const p of token.included) if (p.type === 'pool') p.attributes.price_change_percentage.h24 = '-100'

const routes: Record<string, { status: number; body?: unknown }> = {
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a price above zero is not shown beside "-100.0% in 24 h"', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()
  expect(screen.getByText(/^\$0\.19/)).toBeTruthy()
  expect(screen.queryByText(/100\.0% in 24 h/)).toBeNull()
})
