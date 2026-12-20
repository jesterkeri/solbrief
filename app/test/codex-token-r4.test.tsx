/// <reference types="jest" />
// Regression tests for Codex's token checker review, round 4, blockers 1 and 2, built from the reviewer's probes on the
// real screen with real saved CoinGecko answers (src/features/token/data/fixtures), changed only as each test says.
// Holder rows use CoinGecko's documented shape (docs-pippin-holders.json), re-addressed to JUP, as adversary r24 did.
// Each fails on 90a9779. Blocker 3 is in src/features/token/data/codex-token-r4-copy-disjoint.test.ts.
// Run: cd app && npx jest test/codex-token-r4.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react-native'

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
// A complete top-holders list agreeing with a 20% top-10 share. Codex token r6, 3 made a missing list leave the holder
// check not reported, so test 2 and its control need one (setup only, assertions unchanged).
const spread = () => ten('2')
const info = () => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  return i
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
// Each route answers [body, status, headers]; every answer was read by the Worker at `now` unless its headers say.
const stub = (routes: Record<string, [unknown, number?, Record<string, string>?]>) => {
  global.fetch = jest.fn(async (u: string) => {
    const route = new URL(u).pathname.split('/').pop()!
    const [body, status = 200, extra = {}] = routes[route] ?? [{}, 404]
    const headers: Record<string, string> = {
      date: new Date(now).toUTCString(),
      'x-cache': 'MISS',
      'x-read-at': String(now / 1000),
      ...extra,
    }
    return {
      headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
      json: async () => body,
      ok: status >= 200 && status < 300,
      status,
    }
  }) as unknown as typeof fetch
}
const retryHolders = async () =>
  act(async () => {
    await qc.invalidateQueries({ queryKey: ['token-holders', JUP] })
  })

test('1: a failed holders retry does not revive a 64.7% warning that the last list (ten wallets, 40%) contradicted', async () => {
  const routes = {
    holders: [ten('4')],
    search: [{ data: [], included: [] }],
    token: [FIX('jup-token')],
    tokeninfo: [info()],
  }
  stub(routes as never)
  const screen = await show()
  expect(await screen.findByText(/CoinGecko’s answers disagree: the 10 largest wallets listed below hold/)).toBeTruthy()
  expect(screen.queryByText('A few wallets hold most of it')).toBeNull()
  stub({ ...routes, holders: [{}, 502] } as never)
  await retryHolders()
  expect(await screen.findByText('The top holders did not load')).toBeTruthy()
  expect(screen.queryByText('A few wallets hold most of it')).toBeNull()
  expect(screen.queryByText(/^\d+ warning signs?$/)).toBeNull()
  expect(screen.getByText(/the last list that did disagreed with CoinGecko’s summary/)).toBeTruthy()
})

test('1: a failed holders retry does not revive a count of 8 that the last list (ten wallets) contradicted', async () => {
  const i = info()
  i.data.attributes.holders.count = 8
  i.data.attributes.holders.distribution_percentage = { '11_20': '0', '21_40': '0', rest: '0', top_10: '100' }
  const routes = {
    holders: [ten('10')],
    search: [{ data: [], included: [] }],
    token: [FIX('jup-token')],
    tokeninfo: [i],
  }
  stub(routes as never)
  const screen = await show()
  expect(
    await screen.findByText(/CoinGecko’s answers disagree: 10 wallets are listed below, more than the 8/),
  ).toBeTruthy()
  stub({ ...routes, holders: [{}, 502] } as never)
  await retryHolders()
  expect(await screen.findByText('The top holders did not load')).toBeTruthy()
  expect(screen.queryByText(/Only 8 wallets hold it/)).toBeNull()
  // The Market table's holder count row (label "Holders", value "8").
  expect(screen.queryByText('8')).toBeNull()
  expect(screen.queryByText(/^\d+ warning signs?$/)).toBeNull()
})

test('2: safety details served from a 17-minute-old saved copy never give a present-tense all-clear', async () => {
  const i = info()
  i.data.attributes.holders.distribution_percentage = { '11_20': 15, '21_40': 20, rest: 45, top_10: 20 }
  const saved = now - 17 * 60_000
  stub({
    holders: [spread()],
    search: [{ data: [], included: [] }],
    token: [FIX('jup-token')],
    tokeninfo: [i, 200, { 'x-cache': 'STALE', 'x-read-at': String(saved / 1000) }],
  })
  const screen = await show()
  expect(await screen.findByText(/^No warning signs as of /)).toBeTruthy()
  expect(screen.queryByText('No warning signs found')).toBeNull()
  expect(screen.queryByText(/right now/)).toBeNull()
  expect(screen.getByText(/The safety details are from .*They could not be updated/)).toBeTruthy()
})

test('2, control: the same answers all fresh give the all-clear', async () => {
  const i = info()
  i.data.attributes.holders.distribution_percentage = { '11_20': 15, '21_40': 20, rest: 45, top_10: 20 }
  stub({ holders: [spread()], search: [{ data: [], included: [] }], token: [FIX('jup-token')], tokeninfo: [i] })
  const screen = await show()
  expect(await screen.findByText('No warning signs found')).toBeTruthy()
})
