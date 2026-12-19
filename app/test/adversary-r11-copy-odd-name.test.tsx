/// <reference types="jest" />
// Adversary round 11 (token checker). A copy that shares the SYMBOL of a far bigger token but carries an emoji in its
// name (scammers decorate the name; the symbol stays the same). Spec: "a token sharing its name or symbol with another
// token that has at least 10x its liquidity, while this one has no CoinGecko coin id, is flagged". The symbol search
// ("trump", the real saved answer src/features/token/data/fixtures/trump-search.json) shows the real token; the
// screen must flag the copy, not say it could not search.
// Run: cd app && npx jest test/adversary-r11-copy-odd-name.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const COPY = 'DUKWSouWpba51dfwdQMv4yc8jwPHv7SsRTKPcvaCFMS4'
const clone = (x: unknown) => JSON.parse(JSON.stringify(x))
const FIX = {
  info: require('../src/features/token/data/fixtures/jup-info.json'),
  search: require('../src/features/token/data/fixtures/trump-search.json'),
  token: require('../src/features/token/data/fixtures/jup-token.json'),
}

let name: string
global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  let body: any = { error: 'not found' }
  let status = 404
  if (path === 'search') ((body = FIX.search), (status = 200))
  if (path === 'token') {
    body = clone(FIX.token)
    Object.assign(body.data.attributes, { address: COPY, coingecko_coin_id: null, name, symbol: 'TRUMP' })
    body.included.forEach((p: any, i: number) => {
      p.attributes.reserve_in_usd = i === 0 ? '1000' : '10'
      p.relationships.base_token.data.id = `solana_${COPY}`
    })
    body.data.attributes.total_reserve_in_usd = '1020'
    status = 200
  }
  if (path === 'tokeninfo') {
    body = clone(FIX.info)
    Object.assign(body.data.attributes, { address: COPY, coingecko_coin_id: null, is_honeypot: 'no' }) // fixture: the copy is not a CoinGecko coin in any answer
    body.data.attributes.holders.distribution_percentage.top_10 = '20'
    // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
    body.data.attributes.holders.distribution_percentage.rest = String(
      100 -
        Number(body.data.attributes.holders.distribution_percentage.top_10) -
        Number(body.data.attributes.holders.distribution_percentage['11_20']) -
        Number(body.data.attributes.holders.distribution_percentage['21_40']),
    )
    status = 200
  }
  return { json: async () => body, ok: status === 200, status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test.each([
  ['OFFICIAL TRUMP'],
  ['OFFICIAL TRUMP 🇺🇸'],
  ['Official Trump (Fake!)'],
  ['Official Trump Memecoin of the United States of America'],
])('a copy named %j with the symbol TRUMP is flagged against the far bigger TRUMP', async (n) => {
  name = n
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={COPY} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(new RegExp(`^TRUMP · `))).toBeTruthy()
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  await screen.findByText(/^(Name copies|May be a copy of another token|No bigger token with this name)$/)
  expect(await screen.findByText('May be a copy of another token')).toBeTruthy()
})
