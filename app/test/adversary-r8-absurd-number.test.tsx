/// <reference types="jest" />
// Adversary round 8 (token checker). Real saved JUP answers (jup-token.json), changed only where the test says so: the
// token's fully diluted value and market cap are 1e30 dollars, the kind of figure a scam token with a broken supply or
// price gets from CoinGecko. usd() picks its unit by dividing by 1e9 and calls toFixed, which switches to exponent form
// from 1e21, so the screen prints "$1e+21B", a number in a form no person reads as dollars (r2 and r3 already
// refused exponent form for prices).
// Run: cd app && npx jest test/adversary-r8-absurd-number.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const token = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))
token.data.attributes.fdv_usd = '1000000000000000000000000000000'
token.data.attributes.market_cap_usd = '900000000000000000000000000000'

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

test('no figure on the screen is written in exponent form', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  // Either shown in full or not reported are fine; "$1e+21B" is not.
  expect(screen.queryByText(/\d[eE][+-]?\d/)).toBeNull()
})
