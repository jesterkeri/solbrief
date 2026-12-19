/// <reference types="jest" />
// The token checker screen against real CoinGecko onchain answers (saved 2026-12-18 from the public onchain API,
// the same schema as the paid routes our backend proxies: src/features/token/data/fixtures). Each backend route
// is answered by URL; failures are the backend's real status codes (404 token not found, 429 busy, 502 upstream).
// Wording per Codex token r2 (7, 8): the close is dated, and the day's volume names when its 24 hours end.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { freshChart, freshHolderChart, infoCounting } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({
  getStringAsync: jest.fn(async () => '  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN \n'),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const SOL = 'So11111111111111111111111111111111111111112'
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
  expect(screen.getAllByText('Powered by CoinGecko API').length).toBeGreaterThan(0)
  expect(screen.getByText(/Not advice/)).toBeTruthy()
  // No verdict ever says "safe".
  expect(screen.queryByText(/^(Safe|Looks safe)/)).toBeNull()
  expect(asked).toEqual(
    expect.arrayContaining([
      `https://api.example.invalid/coingecko/token?address=${JUP}`,
      `https://api.example.invalid/coingecko/tokeninfo?address=${JUP}`,
    ]),
  )
  // The only search is the look-alike check on the token's own symbol; no result list is shown.
  // The look-alike check searches the symbol and the name (adversary r3: a copy can share only the name).
  expect(asked.filter((u) => u.includes('/search'))).toEqual([
    'https://api.example.invalid/coingecko/search?query=jup',
    'https://api.example.invalid/coingecko/search?query=jupiter',
  ])
  expect(screen.queryByText('Pick the token')).toBeNull()
})

test('picking a search result opens that token', async () => {
  routes.search = {
    status: 200,
    body: {
      data: FIX.token.included.slice(0, 1).map((p: object) => ({
        ...p,
        relationships: {
          base_token: { data: { id: `solana_${JUP}` } },
          quote_token: { data: { id: `solana_${SOL}` } },
        },
      })),
      // The pool's quote token too, as the live search answer includes it (adversary r34). Its name and symbol are
      // from GeckoTerminal's tokens/multi answer, 19 Dec 2026.
      included: [
        { type: 'token', attributes: { address: JUP, name: 'Jupiter', symbol: 'JUP' } },
        { type: 'token', attributes: { address: SOL, name: 'Wrapped SOL', symbol: 'SOL' } },
      ],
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

// Codex token r1, 9 overruled hiding everything: the safety details do not need the market answer, so what they found
// is shown and counts (the real JUP holder split is a warning), and every check that needs the market is not reported.
test('the market answer failing is an error, never an empty report, and the safety checks still show', async () => {
  routes.token = { status: 502, body: { error: 'upstream unavailable' } }
  await show(JUP)
  expect(await screen.findByText('We could not check this token')).toBeTruthy()
  expect(await screen.findByText('Liquidity')).toBeTruthy()
  for (const row of ['Liquidity', 'Pool age', 'Buyers and sellers', 'Name copies'])
    expect(screen.getByLabelText(`Not reported: ${row}. CoinGecko did not report this.`)).toBeTruthy()
  expect(screen.queryByText('No warning signs found')).toBeNull()
})

test('input too short to search is refused on the phone, without a request', async () => {
  await show()
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), 'a')
  await fireEvent.press(screen.getByText('Check'))
  expect(screen.getByText('Nothing to search for')).toBeTruthy()
  expect(asked).toEqual([])
})

// ---- Analytics: the 7-day chart, holders, and the look-alike check ----
const CHART = freshChart(require('../src/features/token/data/fixtures/jup-chart.json'))
const PENGU_SEARCH = require('../src/features/token/data/fixtures/pengu-search.json')
// CoinGecko's documented examples for the paid-only holder routes, re-addressed to JUP for the screen.
const DOC_HOLDERS = require('../src/features/token/data/fixtures/docs-pippin-holders.json')
const DOC_HISTORY = require('../src/features/token/data/fixtures/docs-pippin-holderchart.json')
const forJup = {
  holderchart: freshHolderChart(DOC_HISTORY, JUP),
  holders: { ...DOC_HOLDERS, data: { ...DOC_HOLDERS.data, id: `solana_${JUP}` } },
}

test('the report shows the 7-day chart, the holder trend and the top holders, each with the credit', async () => {
  routes.chart = { status: 200, body: CHART }
  routes.holders = { status: 200, body: forJup.holders }
  routes.holderchart = { status: 200, body: forJup.holderchart }
  routes.tokeninfo = { status: 200, body: infoCounting(FIX.info, 52_865) }
  await show(JUP)
  expect(await screen.findByText(/below its 7-day high of|at its 7-day high/)).toBeTruthy()
  expect(
    screen.getByText(/traded in the 24 hours to \d\d:\d\d UTC, \d+ \w+, .*× an average day this week/),
  ).toBeTruthy()
  expect(screen.getByLabelText(/^Price over 7 days\. Last 4-hour close \$/)).toBeTruthy()
  expect(await screen.findByText('52,865 holders, up 0.1% in 1 day.')).toBeTruthy()
  expect(screen.getByText(/^Wallet 1 · /)).toBeTruthy()
  expect(screen.getByText('31.00% · $6.16M')).toBeTruthy()
  expect(screen.getAllByText('Powered by CoinGecko API').length).toBeGreaterThanOrEqual(3)
  const pool = FIX.token.included.find((p: { type: string }) => p.type === 'pool').attributes.address
  expect(asked).toContain(`https://api.example.invalid/coingecko/chart?pool=${pool}&token=${JUP}`)
})

test('holders the plan leaves out say so plainly; the rest of the report stays', async () => {
  routes.chart = { status: 200, body: CHART }
  routes.holders = { status: 403, body: { error: 'not on plan' } }
  routes.holderchart = { status: 403, body: { error: 'not on plan' } }
  await show(JUP)
  expect(await screen.findByText('Top holders: Not available on Sol Brief’s current CoinGecko plan.')).toBeTruthy()
  expect(screen.getByText('Holder history: Not available on Sol Brief’s current CoinGecko plan.')).toBeTruthy()
  expect(screen.getByText('No one can mint more')).toBeTruthy()
  expect(await screen.findByText(/^Last 4-hour close \$.*7-day high/)).toBeTruthy()
})

test('a chart that fails is an error with Try again in its own section', async () => {
  routes.chart = { status: 502, body: { error: 'upstream unavailable' } }
  await show(JUP)
  expect(await screen.findByText('The price history did not load')).toBeTruthy()
  expect(screen.getByText('No one can mint more')).toBeTruthy()
})

test('a token with the same name as a far bigger, listed one is flagged as a possible copy', async () => {
  const COPY = 'DUKWSouWpba51dfwdQMv4yc8jwPHv7SsRTKPcvaCFMS4'
  const token = JSON.parse(JSON.stringify(FIX.token))
  Object.assign(token.data.attributes, {
    address: COPY,
    coingecko_coin_id: null,
    name: 'Pudgy Penguins',
    symbol: 'PENGU',
  })
  for (const p of token.included) if (p.type === 'pool') p.attributes.reserve_in_usd = '1000'
  // The real search lists this copy with a $59,784 pool, so its total is at least that (adversary r31 refuses a total
  // the search contradicts). The real token's listed pools still hold over ten times as much.
  token.data.attributes.total_reserve_in_usd = '60000'
  routes.token = { status: 200, body: token }
  routes.tokeninfo = { status: 404, body: { error: 'token not found' } }
  routes.search = { status: 200, body: PENGU_SEARCH }
  await show(COPY)
  expect(await screen.findByText('May be a copy of another token')).toBeTruthy()
  expect(screen.getByText(/2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv/)).toBeTruthy()
  expect(asked).toContain('https://api.example.invalid/coingecko/search?query=pengu')
})

test('the verdict waits for the safety details instead of judging without them', async () => {
  let release: (v: unknown) => void = () => undefined
  const slow = new Promise((r) => (release = r))
  const real = global.fetch
  global.fetch = jest.fn(async (url: string) => {
    if (url.includes('/tokeninfo')) await slow
    return (real as unknown as (u: string) => Promise<Response>)(url)
  }) as unknown as typeof fetch
  try {
    await show(JUP)
    expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()
    expect(screen.getByText('Still checking')).toBeTruthy()
    expect(screen.queryByText(/No warning signs/)).toBeNull()
    release(null)
    expect(await screen.findByText('No one can mint more')).toBeTruthy()
    expect(screen.queryByText('Still checking')).toBeNull()
  } finally {
    global.fetch = real
  }
})

test('the app reads an address exactly as the backend does: 32 bytes of base58, not any long word', async () => {
  const { looksLikeAddress } = require('@/features/token/data/token-api')
  expect(looksLikeAddress(JUP)).toBe(true)
  expect(looksLikeAddress('So11111111111111111111111111111111111111112')).toBe(true)
  expect(looksLikeAddress('abcdefghijkmnopqrstuvwxyzabcdefgh')).toBe(false)
  // So a long base58-looking word is searched as a name, not sent as an address the backend would refuse.
  await show()
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), 'abcdefghijkmnopqrstuvwxyzabcdefg')
  await fireEvent.press(screen.getByText('Check'))
  await screen.findByText(/No tokens found|Pick the token/)
  expect(asked[0]).toBe('https://api.example.invalid/coingecko/search?query=abcdefghijkmnopqrstuvwxyzabcdefg')
})
