/// <reference types="jest" />
// Adversary round 13 (token checker). Spec: "a real token is never flagged" and "Missing or contradictory data is 'not
// reported'". The safety answer (tokeninfo) carries the token's CoinGecko coin id too (real saved jup-info.json:
// "coingecko_coin_id": "jupiter-exchange-solana"). Here the token answer lacks the id while the safety answer of the
// same token has it, and a far bigger token shares the symbol (real saved trump-search.json). r12 handled the search
// answer disagreeing; the safety answer disagreeing is the same contradiction, and the screen shows both answers.
// The address is a made-up one with the real JUP answers re-addressed to it, the way adversary-r11-copy-odd-name does.
// Run: cd app && npx jest test/adversary-r13-info-says-listed.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const TOK = 'DUKWSouWpba51dfwdQMv4yc8jwPHv7SsRTKPcvaCFMS4'
const clone = (x: unknown) => JSON.parse(JSON.stringify(x))
const FIX = {
  info: require('../src/features/token/data/fixtures/jup-info.json'),
  search: require('../src/features/token/data/fixtures/trump-search.json'),
  token: require('../src/features/token/data/fixtures/jup-token.json'),
}

global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  let body: any = { error: 'not found' }
  let status = 404
  if (path === 'search') ((body = FIX.search), (status = 200))
  if (path === 'token') {
    body = clone(FIX.token)
    // The token answer has no coin id.
    Object.assign(body.data.attributes, {
      address: TOK,
      coingecko_coin_id: null,
      name: 'Official Trump',
      symbol: 'TRUMP',
    })
    body.included.forEach((p: any, i: number) => {
      p.attributes.reserve_in_usd = i === 0 ? '1000' : '10'
      p.relationships.base_token.data.id = `solana_${TOK}`
    })
    body.data.attributes.total_reserve_in_usd = '1020'
    status = 200
  }
  if (path === 'tokeninfo') {
    body = clone(FIX.info)
    // The safety answer of the same token says it is a CoinGecko coin.
    Object.assign(body.data.attributes, { address: TOK, coingecko_coin_id: 'official-trump', is_honeypot: 'no' })
    status = 200
  }
  return { json: async () => body, ok: status === 200, status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a token whose safety answer says it is a CoinGecko coin is not flagged as a copy', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={TOK} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  await screen.findByText(
    /^(Name copies|May be a copy of another token|No bigger token with this name|Shares its name)/,
  )
  expect(screen.queryByText('May be a copy of another token')).toBeNull()
})
