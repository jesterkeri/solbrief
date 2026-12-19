/// <reference types="jest" />
// Adversary round 8 (token checker). Same set-up as adversary-r3-name-copy (real saved PENGU search and JUP answers): a
// token named like the real Pudgy Penguins, with no CoinGecko coin id and 1/1000 of its liquidity. The spec says the
// "May be a copy of another token" flag comes "with the bigger token's address". The screen writes only the first and
// last four characters ("2zMM…uauv"), which cannot be checked against anything: the row is not selectable, and the
// full address is nowhere on the screen. The warning tells the person to "check you have the right address" without
// giving the right one.
// Run: cd app && npx jest test/adversary-r8-copy-address.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const COPY = 'DUKWSouWpba51dfwdQMv4yc8jwPHv7SsRTKPcvaCFMS4'
const REAL = '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv'
const FIX = {
  info: require('../src/features/token/data/fixtures/jup-info.json'),
  pengu: require('../src/features/token/data/fixtures/pengu-search.json'),
  token: require('../src/features/token/data/fixtures/jup-token.json'),
}
const own = JSON.parse(JSON.stringify(FIX.pengu))
own.data = own.data.filter((p: any) => p.relationships.base_token.data.id === `solana_${COPY}`)
const token = JSON.parse(JSON.stringify(FIX.token))
Object.assign(token.data.attributes, {
  address: COPY,
  coingecko_coin_id: null,
  name: 'Pudgy Penguins',
  symbol: 'PENGU2',
  // The real search lists this copy with a $59,784 pool, so its total is at least that (adversary r31 refuses a total
  // the search contradicts). The real token's listed pools still hold over ten times as much.
  total_reserve_in_usd: '60000',
})
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any, i: number) => {
    p.attributes.reserve_in_usd = i === 0 ? '1000' : '10'
    p.relationships.base_token.data.id = `solana_${COPY}`
  })
const info = JSON.parse(JSON.stringify(FIX.info))
Object.assign(info.data.attributes, { address: COPY, coingecko_coin_id: null, is_honeypot: 'no' }) // fixture: the copy is not a CoinGecko coin in any answer

global.fetch = jest.fn(async (url: string) => {
  const u = new URL(url)
  const path = u.pathname.replace('/coingecko/', '')
  const body =
    path === 'search'
      ? u.searchParams.get('query') === 'pengu2'
        ? own
        : FIX.pengu
      : path === 'token'
        ? token
        : path === 'tokeninfo'
          ? info
          : { error: 'not found' }
  const status = path === 'search' || path === 'token' || path === 'tokeninfo' ? 200 : 404
  return { json: async () => body, ok: status === 200, status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('the copy warning gives the bigger token full address, not its first and last four characters', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={COPY} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('May be a copy of another token')).toBeTruthy()
  expect(screen.getByText(new RegExp(REAL))).toBeTruthy()
})
