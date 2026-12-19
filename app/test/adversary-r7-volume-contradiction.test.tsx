/// <reference types="jest" />
// Adversary round 7 (token checker). Real saved JUP answers (jup-token.json), changed only where the test says so: the
// token's 24 h volume (all pools together) is $1,000.50, while its biggest pool alone is listed with $776,826 traded in
// 24 h. All pools together cannot trade less than one of them. r5 fixed the same contradiction for liquidity
// (total under the biggest pool is "not reported"); the volume row has no such guard, so the screen prints both numbers.
// Run: cd app && npx jest test/adversary-r7-volume-contradiction.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.data.attributes.volume_usd.h24 = '1000.5'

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

test('the token is not shown trading $1.0K in 24 h while one of its pools is shown trading $776.8K', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  const tokenRow = screen.queryByText('$1.0K')
  const poolLine = screen.queryByText(/\$776\.8K traded in 24 h/)
  // Either side may be dropped by a fix, but not both shown.
  expect(tokenRow !== null && poolLine !== null).toBe(false)
})
