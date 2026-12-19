/// <reference types="jest" />
// Adversary round 17 (token checker). Spec: "Missing or contradictory data is 'not reported' and never counts as a
// pass." The safety details say the 10 largest wallets hold 20%; the top-holders list (a separate request, still
// loading) will say the two largest alone hold 39.76% (adversary r5 made the screen call that contradiction "not
// reported"). Until that list arrives, the row already reads "Holdings are spread out" with the green tick: a pass
// on a share the screen is about to contradict. The verdict waits ("Still checking"), the row does not.
// Real saved JUP answers plus CoinGecko's documented top-holders example (docs-pippin-holders.json, re-addressed to JUP).
// Run: cd app && npx jest test/adversary-r17-pass-while-holders-load.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const copy = (x: unknown) => JSON.parse(JSON.stringify(x))
const info = copy(require('../src/features/token/data/fixtures/jup-info.json'))
info.data.attributes.is_honeypot = 'no'
info.data.attributes.holders.distribution_percentage.top_10 = '20'
info.data.attributes.holders.distribution_percentage.rest = String(
  100 -
    Number(info.data.attributes.holders.distribution_percentage.top_10) -
    Number(info.data.attributes.holders.distribution_percentage['11_20']) -
    Number(info.data.attributes.holders.distribution_percentage['21_40']),
)
const token = copy(require('../src/features/token/data/fixtures/jup-token.json'))
const DOC_HOLDERS = require('../src/features/token/data/fixtures/docs-pippin-holders.json')
const holders = { ...DOC_HOLDERS, data: { ...DOC_HOLDERS.data, id: `solana_${JUP}` } }

let releaseHolders: () => void = () => undefined
const gate = new Promise<void>((r) => {
  releaseHolders = r
})
const answer = (body: unknown) => ({ json: async () => body, ok: true, status: 200 })
global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  if (path === 'holders') {
    await gate
    return answer(holders)
  }
  if (path === 'search') return answer({ data: [], included: [] })
  if (path === 'token') return answer(token)
  if (path === 'tokeninfo') return answer(info)
  return { json: async () => ({ error: 'not found' }), ok: false, status: 404 }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('the holder row is not a pass while the list that may contradict it is still loading', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()
  expect(await screen.findByText('No one can mint more')).toBeTruthy()
  expect(await screen.findByText('Still checking')).toBeTruthy()
  await new Promise((r) => setTimeout(r, 300))
  expect(screen.queryByText('Still checking')).toBeTruthy()
  expect(screen.queryByText('Holdings are spread out')).toBeNull()
  releaseHolders()
  expect(await screen.findByText('31.00% · $6.16M')).toBeTruthy()
  expect(screen.queryByText('Holdings are spread out')).toBeNull()
})
