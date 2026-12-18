/// <reference types="jest" />
// The token checker screen against real CoinGecko onchain answers (saved 2026-12-18 from the public onchain API,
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
const asked: string[] = []
global.fetch = jest.fn(async (url: string) => {
  asked.push(url)
  const path = new URL(url).pathname.replace('/coingecko/', '')
  const a = routes[path] ?? { body: { error: 'not found' }, status: 404 }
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
  routes = {
    info: { status: 200, body: FIX.info },
    search: { status: 200, body: FIX.search },
    token: { status: 200, body: FIX.token },
  }
  routes.tokeninfo = routes.info!
})

test('searching a name lists the tokens found, with a warning about copied names and the CoinGecko credit', async () => {
  await show()
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), '$BONK')
  await fireEvent.press(screen.getByText('Check'))
  expect(await screen.findByText(/^Bonk · Bonk$/)).toBeTruthy()
  expect(asked[0]).toBe('https://api.example.invalid/coingecko/search?query=bonk')
  expect(screen.getByText(/Names and symbols can be copied/)).toBeTruthy()
  expect(screen.getByText('Powered by CoinGecko API')).toBeTruthy()
})

test('pasting an address opens its report straight away: price, verdict, every check, market, credit', async () => {
  await show()
  await fireEvent.press(screen.getByLabelText('Paste an address'))
  expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()
  expect(await screen.findByText('No one can mint more')).toBeTruthy()
  expect(screen.getByText('No one can freeze it')).toBeTruthy()
  expect(screen.getByText(/The 10 largest wallets hold/)).toBeTruthy()
  expect(screen.getByText('Liquidity, all pools')).toBeTruthy()
  expect(screen.getByText('Biggest pools')).toBeTruthy()
  expect(screen.getByText('Powered by CoinGecko API')).toBeTruthy()
  expect(screen.getByText(/Not advice/)).toBeTruthy()
  // No verdict ever says "safe".
  expect(screen.queryByText(/^(Safe|Looks safe)/)).toBeNull()
  expect(asked).toEqual(
    expect.arrayContaining([
      `https://api.example.invalid/coingecko/token?address=${JUP}`,
      `https://api.example.invalid/coingecko/tokeninfo?address=${JUP}`,
    ]),
  )
  expect(asked.some((u) => u.includes('/search'))).toBe(false)
})

test('picking a search result opens that token', async () => {
  routes.search = {
    status: 200,
    body: {
      data: FIX.token.included
        .slice(0, 1)
        .map((p: object) => ({ ...p, relationships: { base_token: { data: { id: `solana_${JUP}` } } } })),
      included: [{ type: 'token', attributes: { address: JUP, name: 'Jupiter', symbol: 'JUP' } }],
    },
  }
  await show()
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), 'jup')
  await fireEvent.press(screen.getByText('Check'))
  await fireEvent.press(await screen.findByText(/^JUP · Jupiter$/))
  expect(await screen.findByText('No one can mint more')).toBeTruthy()
})

test('an address CoinGecko does not know says so', async () => {
  routes.token = { status: 404, body: { error: 'token not found' } }
  await show(JUP)
  expect(await screen.findByText('Token not found')).toBeTruthy()
})

test('when the backend is out of budget the screen says busy, with a retry', async () => {
  routes.search = { status: 429, body: { error: 'busy' } }
  await show()
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), 'wif')
  await fireEvent.press(screen.getByText('Check'))
  expect(await screen.findByText('Busy right now')).toBeTruthy()
  expect(screen.getByText(/Try the search again in a minute/)).toBeTruthy()
  expect(screen.getByText('Try again')).toBeTruthy()
})

test('if only the safety details fail, the market still shows and the missing checks are named', async () => {
  routes.tokeninfo = { status: 502, body: { error: 'upstream unavailable' } }
  await show(JUP)
  expect(await screen.findByText(/Safety details did not load/)).toBeTruthy()
  expect(screen.getByText('Liquidity, all pools')).toBeTruthy()
  expect(screen.queryByText('No one can mint more')).toBeNull()
})

test('the market answer failing is an error, never an empty report', async () => {
  routes.token = { status: 502, body: { error: 'upstream unavailable' } }
  await show(JUP)
  expect(await screen.findByText('We could not check this token')).toBeTruthy()
  expect(screen.queryByText(/warning sign/)).toBeNull()
})

test('input too short to search is refused on the phone, without a request', async () => {
  await show()
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), 'a')
  await fireEvent.press(screen.getByText('Check'))
  expect(screen.getByText('Nothing to search for')).toBeTruthy()
  expect(asked).toEqual([])
})
