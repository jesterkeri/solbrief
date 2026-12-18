/// <reference types="jest" />
// Adversary round 6 (token checker). Spec: "Each section loads and fails on its own, with Try again." The look-alike
// check is a search the report makes by itself (two searches, symbol and name). When the backend answers 429 (the shared
// budget is spent, the likeliest failure on the open routes) the check says it could not search, the verdict cannot
// reach "No warning signs found", and nothing on the screen offers to try that search again.
// Real saved JUP answers; every other part of the report loads, so the only thing to retry is the search.
// Run: cd app && npx jest test/adversary-r6-lookalike-retry.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: { error: 'token not found' }, status: 404 },
  holderchart: { body: { error: 'not on plan' }, status: 403 },
  holders: { body: { error: 'not on plan' }, status: 403 },
  search: { body: { error: 'busy' }, status: 429 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a look-alike search that fails with 429 can be tried again', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('We could not search for other tokens with this name.')).toBeTruthy()
  expect(screen.getByText('No one can mint more')).toBeTruthy()
  expect(screen.queryByText('Try again')).not.toBeNull()
})
