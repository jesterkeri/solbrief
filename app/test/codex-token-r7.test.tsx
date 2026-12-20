/// <reference types="jest" />
// Regression tests for Codex's token checker review, round 7, blockers 1 to 3, built from the reviewer's probes on the
// real screen with real saved CoinGecko answers (src/features/token/data/fixtures), changed only as each test says.
// Holder rows use CoinGecko's documented shape (docs-pippin-holders.json), re-addressed to JUP, as adversary r24 did;
// the holder history uses its documented shape (docs-pippin-holderchart.json), re-addressed the same way.
// 1: every different wallet a top-holders answer names is a holder, share or not, so a list naming ten contradicts a
//    count of eight even when one share is missing. 2: a name the market answer left out is not searched as the
//    symbol standing in for it, so the name check cannot pass. 3: a top-holders read that failed or is incomplete
//    leaves the holder check not reported, a warning from the summary included; a plan refusal does not.
// Run: cd app && npx jest test/codex-token-r7.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))
process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const FIX = (file: string) => JSON.parse(JSON.stringify(require(`../src/features/token/data/fixtures/${file}.json`)))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const now = Date.parse('2026-12-19T12:00:00.000Z')
const WALLETS = [
  'u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w',
  '28RWPC6XPxSxUVjd27KiNRtcHVxKtd6cjms7eBcxiqdV',
  'PKEzqpwi8GinpsKmUmFFsxhFRa751aZZfJkaN6UjDF2',
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  'So11111111111111111111111111111111111111112',
  'C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg',
  'C1MgLojNLWBKADvu9BHdtgzz1oZX4dZ5zGdGcgvvW8Wz',
  'Et6HnPjetV8AzmxNAfzKJ6ax5VM82ZB7phY465Ns5iZW',
  'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump',
  'FAqh648xeeaTqL7du49sztp9nfj5PjRQrfvaMccyd9cz',
]
// Ten wallets of `pct` each.
const ten = (pct: string) => {
  const doc = FIX('docs-pippin-holders')
  const row = doc.data.attributes.holders[0]
  doc.data.id = `solana_${JUP}`
  doc.data.attributes.holders = WALLETS.map((address, i) => ({
    ...row,
    address,
    label: null,
    percentage: pct,
    rank: i + 1,
    value: '1000',
  }))
  return doc
}
// The safety details with the given top-10 share (the rest spread so the shares add up), and nothing else flagged.
const info = (top10 = 20) => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  i.data.attributes.holders.distribution_percentage =
    top10 === 20
      ? { '11_20': 15, '21_40': 20, rest: 45, top_10: 20 }
      : { '11_20': 15, '21_40': 10, rest: Number((75 - top10).toFixed(1)), top_10: top10 }
  return i
}
// Thirty daily holder counts of `count`, the newest read today.
const history = (count: number) => {
  const doc = FIX('docs-pippin-holderchart')
  doc.meta.token.address = JUP
  doc.data.attributes.token_holders_list = Array.from({ length: 30 }, (_, n) => [
    new Date(Date.parse('2026-12-19T00:00:00.000Z') - (29 - n) * 86_400_000).toISOString(),
    count,
  ])
  return doc
}

let qc: QueryClient
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
})
afterEach(() => qc.clear())
const show = () =>
  render(
    <QueryClientProvider client={qc}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
type Answer = [unknown, number?]
// Each route answers [body, status]; the search answers by its query. Every answer was read by the Worker at `now`.
const stub = (routes: Record<string, Answer>, search: Record<string, unknown> = {}) => {
  global.fetch = jest.fn(async (u: string) => {
    const url = new URL(u)
    const route = url.pathname.split('/').pop()!
    const [body, status = 200] =
      route === 'search'
        ? [search[url.searchParams.get('query') ?? ''] ?? { data: [], included: [] }]
        : (routes[route] ?? [{}, 404])
    const headers: Record<string, string> = {
      date: new Date(now).toUTCString(),
      'x-cache': 'MISS',
      'x-read-at': String(now / 1000),
    }
    return {
      headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
      json: async () => body,
      ok: status >= 200 && status < 300,
      status,
    }
  }) as unknown as typeof fetch
}

test('1: a first list naming ten wallets, one share missing, contradicts a holder count of 8', async () => {
  const i = info(100)
  i.data.attributes.holders.count = 8
  i.data.attributes.holders.distribution_percentage = { '11_20': '0', '21_40': '0', rest: '0', top_10: '100' }
  const list = ten('10')
  list.data.attributes.holders[9].percentage = null
  stub({ holderchart: [history(8)], holders: [list], token: [FIX('jup-token')], tokeninfo: [i] })
  const screen = await show()
  expect(await screen.findByText(/its holder lists disagreed with its summary/)).toBeTruthy()
  // The ten wallets are listed.
  expect(screen.getAllByText(/^#\d+/).length).toBe(10)
  expect(screen.queryByText(/Only 8 wallets hold it/)).toBeNull()
  // Neither the Market table's holder count row (label "Holders", value "8") nor the trend's headline.
  expect(screen.queryByText('8')).toBeNull()
  expect(screen.queryByText(/^8 holders/)).toBeNull()
  expect(await screen.findByText(/disagrees with its own holder shares, so no trend is shown/)).toBeTruthy()
  expect(screen.queryByText(/^\d+ warning signs?$/)).toBeNull()
})

test('1, control: the same list with every share given still contradicts it', async () => {
  const i = info(100)
  i.data.attributes.holders.count = 8
  i.data.attributes.holders.distribution_percentage = { '11_20': '0', '21_40': '0', rest: '0', top_10: '100' }
  stub({ holderchart: [history(8)], holders: [ten('10')], token: [FIX('jup-token')], tokeninfo: [i] })
  const screen = await show()
  expect(
    await screen.findByText(/CoinGecko’s answers disagree: 10 wallets are listed below, more than the 8/),
  ).toBeTruthy()
  expect(screen.queryByText(/Only 8 wallets hold it/)).toBeNull()
})

// The token answer gives the symbol JUP but no name, and no coin id; the safety details agree it has no coin id.
const unnamed = () => {
  const t = FIX('jup-token')
  delete t.data.attributes.name
  t.data.attributes.coingecko_coin_id = null
  return t
}
const unlistedInfo = () => {
  const i = info()
  i.data.attributes.coingecko_coin_id = null
  return i
}
// A search answer with one pool at 20x this token's liquidity, whose base token has the given symbol and name.
const bigger = (symbol: string, name: string) => {
  const f = FIX('bonk-search')
  const pool = f.data[0]
  pool.attributes.reserve_in_usd = '60000000'
  f.data = [pool]
  const base = f.included.find((t: { id: string }) => t.id === pool.relationships.base_token.data.id)
  base.attributes.symbol = symbol
  base.attributes.name = name
  return f
}

test('2: a token whose market answer leaves out its name gets no all-clear from a symbol-only search', async () => {
  stub({ holders: [ten('2')], token: [unnamed()], tokeninfo: [unlistedInfo()] }, { jupiter: bigger('BETA', 'Jupiter') })
  const screen = await show()
  expect(await screen.findByText('Holdings are spread out')).toBeTruthy()
  expect(await screen.findByText('We could not search for other tokens with this name.')).toBeTruthy()
  expect(screen.queryByText('No bigger token with this name')).toBeNull()
  expect(screen.queryByText('No warning signs found')).toBeNull()
})

test('2, control: with no name, a bigger token sharing its symbol is still a copy', async () => {
  stub({ holders: [ten('2')], token: [unnamed()], tokeninfo: [unlistedInfo()] }, { jup: bigger('JUP', 'Other') })
  const screen = await show()
  expect(await screen.findByText('May be a copy of another token')).toBeTruthy()
})

for (const [what, holders] of [
  ['lists no wallets', () => [{ ...ten('2'), data: { ...ten('2').data, attributes: { holders: [] } } }]],
  ['is "not found"', () => [{}, 404]],
  ['failed', () => [{ error: 'upstream' }, 502]],
] as [string, () => Answer][]) {
  test(`3: a first top-holders answer that ${what} does not count the summary's 64.7% as a warning`, async () => {
    stub({ holders: holders(), token: [FIX('jup-token')], tokeninfo: [info(64.7)] })
    const screen = await show()
    expect(await screen.findByText(/Its summary says: The 10 largest wallets hold 64.7%/)).toBeTruthy()
    expect(screen.queryByText('A few wallets hold most of it')).toBeNull()
    expect(screen.queryByText(/^\d+ warning signs?$/)).toBeNull()
  })
}

test('3, control: a complete list that agrees with 64.7% keeps the warning', async () => {
  stub({ holders: [ten('6.47')], token: [FIX('jup-token')], tokeninfo: [info(64.7)] })
  const screen = await show()
  expect(await screen.findByText('A few wallets hold most of it')).toBeTruthy()
  expect(screen.getByText('1 warning sign')).toBeTruthy()
})

test('3, control: a plan that does not include the top holders keeps the summary’s warning', async () => {
  stub({ holders: [{ error: 'not on plan' }, 403], token: [FIX('jup-token')], tokeninfo: [info(64.7)] })
  const screen = await show()
  expect(await screen.findByText('A few wallets hold most of it')).toBeTruthy()
  expect(screen.getByText('1 warning sign')).toBeTruthy()
})
