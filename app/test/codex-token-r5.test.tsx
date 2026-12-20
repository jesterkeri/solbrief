/// <reference types="jest" />
// Regression tests for Codex's token checker review, round 5, blocker 2, built from the reviewer's probes on the real
// screen with real saved CoinGecko answers (src/features/token/data/fixtures), changed only as each test says. Holder
// rows use CoinGecko's documented shape (docs-pippin-holders.json), re-addressed to JUP, as adversary r24 did. A
// holders answer that loads (200) but lists no wallets, or leaves the shares out, gives nothing to compare, so it does
// not undo the disagreement the last full list showed. The first two fail on a06f68a. Blocker 1 is in
// src/features/token/data/codex-token-r5-copy-one-read.test.ts.
// Run: cd app && npx jest test/codex-token-r5.test.tsx --testTimeout=60000 --maxWorkers=3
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

const empty = () => {
  const doc = ten('10')
  doc.data.attributes.holders = []
  return doc
}
const noShares = () => {
  const doc = ten('4')
  for (const h of doc.data.attributes.holders) h.percentage = null
  return doc
}

test('2: an empty holders list does not bring back a count of 8 that the last list (ten wallets) contradicted', async () => {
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
  stub({ ...routes, holders: [empty()] } as never)
  await retryHolders()
  expect(await screen.findByText(/the last complete one disagreed with its summary/)).toBeTruthy()
  expect(screen.queryByText(/Only 8 wallets hold it/)).toBeNull()
  // The Market table's holder count row (label "Holders", value "8").
  expect(screen.queryByText('8')).toBeNull()
  expect(screen.queryByText(/^\d+ warning signs?$/)).toBeNull()
})

test('2: a holders list without shares does not bring back a 64.7% warning that the last list (40%) contradicted', async () => {
  const routes = {
    holders: [ten('4')],
    search: [{ data: [], included: [] }],
    token: [FIX('jup-token')],
    tokeninfo: [info()],
  }
  stub(routes as never)
  const screen = await show()
  expect(await screen.findByText(/CoinGecko’s answers disagree: the 10 largest wallets listed below hold/)).toBeTruthy()
  stub({ ...routes, holders: [noShares()] } as never)
  await retryHolders()
  expect(await screen.findByText(/the last complete one disagreed with its summary/)).toBeTruthy()
  expect(screen.queryByText('A few wallets hold most of it')).toBeNull()
  expect(screen.queryByText(/^\d+ warning signs?$/)).toBeNull()
})

test('2, control: a new full list that agrees with the summary settles it, and the warning is back', async () => {
  const routes = {
    holders: [ten('4')],
    search: [{ data: [], included: [] }],
    token: [FIX('jup-token')],
    tokeninfo: [info()],
  }
  stub(routes as never)
  const screen = await show()
  expect(await screen.findByText(/CoinGecko’s answers disagree: the 10 largest wallets listed below hold/)).toBeTruthy()
  stub({ ...routes, holders: [ten('6.47')] } as never)
  await retryHolders()
  expect(await screen.findByText('A few wallets hold most of it')).toBeTruthy()
  expect(screen.queryByText(/disagree/)).toBeNull()
})
