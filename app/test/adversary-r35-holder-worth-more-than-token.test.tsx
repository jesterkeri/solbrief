/// <reference types="jest" />
// Adversary round 35 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number" and
// "top 10 holders with label, share and value". A wallet cannot hold more than the token's whole fully diluted value
// (value = amount x price, and every token that can exist is in the fully diluted value). parseHolders only checks a
// holder's value is a number from 0 to under a quadrillion, so a wallet listed at $5 trillion is printed, with its
// share, in the same screen whose Market table says the token's fully diluted value is $1.37B and whose price is
// $0.1996. The holders list is already checked against the safety details (top-10 share, holder count), so a
// cross-check between the sections is in the screen's own character.
// Real saved JUP answers (jup-token.json, jup-info.json, 18 Dec 2026) and CoinGecko's documented top-holders example
// (docs-pippin-holders.json) re-addressed to JUP, with only the first wallet's share (10%) and value ($5e12) changed.
// Run: cd app && npx jest test/adversary-r35-holder-worth-more-than-token.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const holders = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/docs-pippin-holders.json')))
holders.data.id = `solana_${JUP}`
holders.data.attributes.holders[0].percentage = '10'
holders.data.attributes.holders[0].value = '5000000000000'
holders.data.attributes.holders[1].percentage = '5'
holders.data.attributes.holders[1].value = '2500000000000'

const routes: Record<string, { status: number; body?: unknown }> = {
  holders: { body: holders, status: 200 },
  holderchart: { body: { error: 'not on plan' }, status: 403 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a wallet valued at $5 trillion is not printed beside a token worth $1.37 billion fully diluted', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  // Control: the token's own fully diluted value is on the screen.
  expect(await screen.findByText('$1.37B')).toBeTruthy()
  expect(await screen.findByText(/^(No warning signs|\d+ warning signs?|Not enough data)/)).toBeTruthy()
  expect(screen.queryAllByText(/\$5\.00T/)).toEqual([])
})
