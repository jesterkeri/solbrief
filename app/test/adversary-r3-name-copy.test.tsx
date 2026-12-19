/// <reference types="jest" />
// Adversary round 3: a copy that shares the NAME of a bigger token but not its symbol. The token checker screen against real CoinGecko onchain answers (saved 2026-12-18 from the public onchain API,
// the same schema as the paid routes our backend proxies: src/features/token/data/fixtures). Each backend route
// is answered by URL; failures are the backend's real status codes (404 token not found, 429 busy, 502 upstream).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({
  getStringAsync: jest.fn(async () => '  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN \n'),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const FIX = {
  info: require('../src/features/token/data/fixtures/jup-info.json'),
  search: require('../src/features/token/data/fixtures/bonk-search.json'),
  token: require('../src/features/token/data/fixtures/jup-token.json'),
}

type Answer = { status: number; body?: unknown }
let routes: Record<string, Answer>
let searchBy: Record<string, Answer> = {}
const asked: string[] = []
global.fetch = jest.fn(async (url: string) => {
  asked.push(url)
  const path = new URL(url).pathname.replace('/coingecko/', '')
  const query = new URL(url).searchParams.get('query')
  // CoinGecko's pool search matches the query against names, symbols and addresses.
  const a =
    path === 'search' && query !== null && searchBy[query]
      ? searchBy[query]!
      : (routes[path] ?? { body: { error: 'not found' }, status: 404 })
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

const show = (start?: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={start} />
    </QueryClientProvider>,
  )

beforeEach(() => {
  asked.length = 0
  searchBy = {}
  routes = {
    search: { status: 200, body: FIX.search },
    token: { status: 200, body: FIX.token },
    tokeninfo: { status: 200, body: FIX.info },
  }
})

test('a token named like a far bigger listed one is flagged even when its symbol is different', async () => {
  const COPY = 'DUKWSouWpba51dfwdQMv4yc8jwPHv7SsRTKPcvaCFMS4'
  const PENGU_SEARCH = require('../src/features/token/data/fixtures/pengu-search.json')
  // The copy is "Pudgy Penguins" like the real one, with the symbol PENGU2. A search for "pengu2" finds only the copy's
  // own pool (the real pools from the saved answer whose base token is the copy); a search for its name finds both.
  const own = JSON.parse(JSON.stringify(PENGU_SEARCH))
  own.data = own.data.filter((p: any) => p.relationships.base_token.data.id === `solana_${COPY}`)
  expect(own.data.length).toBeGreaterThan(0)
  searchBy.pengu2 = { status: 200, body: own }
  routes.search = { status: 200, body: PENGU_SEARCH }
  const token = JSON.parse(JSON.stringify(FIX.token))
  Object.assign(token.data.attributes, {
    address: COPY,
    coingecko_coin_id: null,
    name: 'Pudgy Penguins',
    symbol: 'PENGU2',
  })
  // The real answer's first pool stays the biggest, at $1,000, so the copy has 1/1000 of the real token's pool.
  token.included
    .filter((p: any) => p.type === 'pool')
    .forEach((p: any, i: number) => {
      p.attributes.reserve_in_usd = i === 0 ? '1000' : '10'
      p.relationships.base_token.data.id = `solana_${COPY}`
    })
  // Its total is its pools' total too (the input left the real $2.96M here; adversary r5 compares with the total).
  // The real search lists this copy with a $59,784 pool, so its total is at least that (adversary r31 refuses a total
  // the search contradicts). The real token's listed pools still hold over ten times as much.
  token.data.attributes.total_reserve_in_usd = '60000'
  routes.token = { status: 200, body: token }
  // Every safety check clean (the real JUP answer with the honeypot check answered and the top 10 under half).
  const info = JSON.parse(JSON.stringify(FIX.info))
  Object.assign(info.data.attributes, { address: COPY, coingecko_coin_id: null, is_honeypot: 'no' }) // fixture: the copy is not a CoinGecko coin in any answer
  info.data.attributes.holders.distribution_percentage.top_10 = '20'
  // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
  info.data.attributes.holders.distribution_percentage.rest = String(
    100 -
      Number(info.data.attributes.holders.distribution_percentage.top_10) -
      Number(info.data.attributes.holders.distribution_percentage['11_20']) -
      Number(info.data.attributes.holders.distribution_percentage['21_40']),
  )
  routes.tokeninfo = { status: 200, body: info }
  await show(COPY)
  expect(await screen.findByText(/^PENGU2 · Pudgy Penguins$/)).toBeTruthy()
  expect(await screen.findByText(/No bigger token with this name|May be a copy/)).toBeTruthy()
  // The report must not pass a copy of a token with 1000x its pool, whatever symbol it carries.
  expect(screen.queryByText(/^No warning signs/)).toBeNull()
  expect(screen.queryByText('No bigger token with this name')).toBeNull()
  expect(await screen.findByText('May be a copy of another token')).toBeTruthy()
})
