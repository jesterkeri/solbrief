/// <reference types="jest" />
// Adversary round 14 (token checker). Spec: "Real data or a clear error; never a ... wrongly labelled ... number" and the
// screen shows each token by its name. The real saved CoinGecko search answer for "trump" (trump-search.json, 2026-12-18)
// carries the name of DJT as "Trump Media &amp; Technology Group Corp. ..." (HTML-escaped, in CoinGecko's own JSON).
// The pick list prints it as received, so a person reads "Trump Media &amp; Technology".
// Run: cd app && npx jest test/adversary-r14-html-entity-name.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const SEARCH = require('../src/features/token/data/fixtures/trump-search.json')

global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  const ok = path === 'search'
  return { json: async () => (ok ? SEARCH : { error: 'not found' }), ok, status: ok ? 200 : 404 }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a token name CoinGecko sent HTML-escaped is not printed as "&amp;"', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck />
    </QueryClientProvider>,
  )
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), 'trump')
  await fireEvent.press(screen.getByText('Check'))
  expect(await screen.findByText(/^TRUMP · OFFICIAL TRUMP$/)).toBeTruthy()
  expect(screen.queryAllByText(/&amp;/)).toHaveLength(0)
})
