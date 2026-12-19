/// <reference types="jest" />
// Adversary round 24 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number"
// and the report shows "CoinGecko's score". The saved JUP safety answer (jup-info.json, 18 Dec 2026) gives
// gt_score 89.61; here only that one field is changed to 99.6, a score that is not perfect. The screen rounds it to
// "100 of 100", the top of the scale, which is what a perfect score would read like (r15 already refuses to round
// "at least" figures up).
// Run: cd app && npx jest test/adversary-r24-score-rounded-up-to-perfect.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const info = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-info.json')))
info.data.attributes.gt_score = 99.6

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: { error: 'not found' }, status: 404 },
  holderchart: { body: { error: 'not found' }, status: 404 },
  holders: { body: { error: 'not found' }, status: 404 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: info, status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a score of 99.6 is not shown as 100 of 100', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/GeckoTerminal score \d+ of 100/)).toBeTruthy()
  expect(screen.queryByText(/score 100 of 100/)).toBeNull()
})
