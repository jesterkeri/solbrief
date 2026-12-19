/// <reference types="jest" />
// Adversary round 7 (token checker). Real saved JUP answers, plus CoinGecko's documented top-holders example
// (docs-pippin-holders.json) re-addressed to JUP, with only the shares changed: two wallets at 70% and 60% of the supply.
// Together they would hold 130% of it. The verdict is already "not reported" for the concentration check (r5), but the
// Holders section still prints both shares as facts. A list that adds up to more than the whole supply is not data.
// Run: cd app && npx jest test/adversary-r7-holders-over-100.test.tsx --testTimeout=60000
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
holders.data.attributes.holders[0].percentage = '70'
holders.data.attributes.holders[0].value = null
holders.data.attributes.holders[1].percentage = '60'
holders.data.attributes.holders[1].value = null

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

test('two wallets listed at 70% and 60% of the supply are not both printed', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect((await screen.findAllByText('Holders')).length).toBeGreaterThan(0)
  // The verdict leaves "Still checking" only once the holders answer is in.
  expect(await screen.findByText(/^(No warning signs|\d+ warning signs?|Not enough data)/)).toBeTruthy()
  // Either share may be dropped by a fix, but not both shown (they add up to 130%).
  expect(screen.queryByText('70.00%') !== null && screen.queryByText('60.00%') !== null).toBe(false)
})
