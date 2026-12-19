/// <reference types="jest" />
// Adversary round 10 (token checker). Never a "rounded-away" number: a wallet in the top 10 that holds 0.004% of the
// supply (a token with millions of holders, where the largest wallet holds a hair) is not "0.00%", which reads as
// no holding at all. Built from CoinGecko's documented top-holders example (docs-pippin-holders.json), re-addressed to
// JUP like the existing screen tests do, with only the first holder's percentage changed.
// Run: cd app && npx jest test/adversary-r10-holder-share-rounded-to-zero.test.tsx --testTimeout=60000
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
holders.data.attributes.holders[0].percentage = '0.004'

const routes: Record<string, { status: number; body?: unknown }> = {
  holders: { body: holders, status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a top-10 wallet holding 0.004% is not shown as 0.00%', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/^Wallet 1 · /)).toBeTruthy()
  expect(screen.queryAllByText(/^0\.00%/).map((n) => String(n.props.children))).toEqual([])
})
