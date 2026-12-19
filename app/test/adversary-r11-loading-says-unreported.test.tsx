/// <reference types="jest" />
// Adversary round 11 (token checker). While the safety details are still loading the verdict says "Still checking",
// but the list under it already says, for mint authority, freeze authority, honeypot and holder concentration,
// "CoinGecko did not report this." That is wrongly labelled: nothing has been answered yet, so nothing is unreported.
// Real saved JUP token answer; the safety-details request is left open, as on a slow connection.
// Run: cd app && npx jest test/adversary-r11-loading-says-unreported.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  if (path === 'tokeninfo') return new Promise(() => {}) // never answers
  const body =
    path === 'token' ? require('../src/features/token/data/fixtures/jup-token.json') : { data: [], included: [] }
  return {
    json: async () => body,
    ok: path === 'token' || path === 'search',
    status: path === 'token' || path === 'search' ? 200 : 404,
  }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('rows whose data has not arrived are not described as "not reported"', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(screen.getByText('Still checking')).toBeTruthy()
  expect(screen.queryAllByText('CoinGecko did not report this.')).toHaveLength(0)
})
