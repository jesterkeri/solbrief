/// <reference types="jest" />
// Adversary round 15 (token checker). Spec: "Missing or contradictory data is 'not reported' and never counts as a
// pass", and no "impossible" number. The safety details (info) say the token has 3 holders, while the top-holders
// list on the same screen names 10 different wallets. Both are CoinGecko answers read at different moments (the count
// is refreshed on its own schedule), so this can happen; the screen then says "Only 3 wallets hold it" as a warning
// sign (and "Holders 3" in the market table) right above ten wallets, each with its share. Built from the real saved
// answers: jup-info.json with only the holder count and buckets changed, docs-pippin-holders.json (CoinGecko's own
// example) with its id moved to this token and ten wallets (the two documented ones, then eight real addresses from
// trump-search.json), each 5%.
// Run: cd app && npx jest test/adversary-r15-count-vs-list.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const copy = (name: string) => JSON.parse(JSON.stringify(require(`../src/features/token/data/fixtures/${name}`)))

const info = copy('jup-info.json')
info.data.attributes.holders.count = 3
info.data.attributes.holders.distribution_percentage = { top_10: '100', '11_20': '0', '21_40': '0', rest: '0' }

const holders = copy('docs-pippin-holders.json')
holders.data.id = `solana_${JUP}`
const real = holders.data.attributes.holders
const more: string[] = copy('trump-search.json')
  .included.filter((i: { type: string }) => i.type === 'token')
  .map((i: { attributes: { address: string } }) => i.attributes.address)
  .slice(0, 8)
holders.data.attributes.holders = [
  ...real,
  ...more.map((address, i) => ({ ...real[1], address, label: null, rank: i + 3 })),
].map((h, i) => ({ ...h, percentage: '5.0000', rank: i + 1 }))

const routes: Record<string, { status: number; body?: unknown }> = {
  holders: { body: holders, status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: copy('jup-token.json'), status: 200 },
  tokeninfo: { body: info, status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('"Only 3 wallets hold it" is not said above a list of ten different holders', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('#10')).toBeTruthy() // the ten-wallet list is on screen
  expect(screen.queryAllByText(/Only \d+ wallets? hold/).map((n) => String(n.props.children))).toEqual([])
})
