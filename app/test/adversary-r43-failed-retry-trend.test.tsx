/// <reference types="jest" />
// Adversary r43: Codex token r4 blocker 1 made the holder check and the Market table's holder count keep a disagreement
// that the last loaded top-holders list showed, even after a retry of that list fails (comparedOf). The Holders section's
// trend still reads the list through heldOf, which is null after a failed retry, so the same count the Market table
// hides ("8", contradicted by ten listed wallets) comes back as the trend's headline ("8 holders, up ...").
// Real CoinGecko shapes (src/features/token/data/fixtures), changed only as the test says, as codex-token-r4.test.tsx does.
// Run: cd app && npx jest test/adversary-r43-failed-retry-trend.test.tsx --testTimeout=60000 --maxWorkers=3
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
const historyEndingOn = (last: number) => {
  const h = FIX('docs-pippin-holderchart')
  h.meta.token.address = JUP
  const today = Math.floor(now / 86_400_000) * 86_400_000
  h.data.attributes.token_holders_list = [
    [new Date(today - 86_400_000).toISOString(), last - 1],
    [new Date(today).toISOString(), last],
  ]
  return h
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
const stub = (routes: Record<string, [unknown, number?]>) => {
  global.fetch = jest.fn(async (u: string) => {
    const route = new URL(u).pathname.split('/').pop()!
    const [body, status = 200] = routes[route] ?? [{}, 404]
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

test('a failed holders retry does not bring back an 8-holder trend that the last list (ten wallets) contradicted', async () => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  i.data.attributes.holders.count = 8
  i.data.attributes.holders.distribution_percentage = { '11_20': '0', '21_40': '0', rest: '0', top_10: '100' }
  const routes = {
    holderchart: [historyEndingOn(8)] as [unknown],
    holders: [ten('10')] as [unknown],
    search: [{ data: [], included: [] }] as [unknown],
    token: [FIX('jup-token')] as [unknown],
    tokeninfo: [i] as [unknown],
  }
  stub(routes)
  const screen = await show()
  expect(
    await screen.findByText(/CoinGecko’s answers disagree: 10 wallets are listed below, more than the 8/),
  ).toBeTruthy()
  // With the list on screen the 8-holder history is rejected.
  expect(screen.queryByText(/^8 holders/)).toBeNull()
  stub({ ...routes, holders: [{}, 502] })
  await act(async () => {
    await qc.invalidateQueries({ queryKey: ['token-holders', JUP] })
  })
  expect(await screen.findByText('The top holders did not load')).toBeTruthy()
  // The Market table keeps leaving the count out (codex-token-r4.test.tsx test 1); the trend must not print it as its
  // headline.
  expect(screen.queryByText('8')).toBeNull()
  expect(screen.queryByText(/^8 holders/)).toBeNull()
})

// The same for the safety details: a retry that fails keeps the earlier answer in the query, and the checks do not read it
// (`i` is null), but the shares it gave (top 10 hold 5%, so at least 200 holders) are no less true for a failed read.
test('a failed safety-details retry does not bring back a 150-holder trend that the last answer (top 10 hold 5%, so 200 or more) contradicted', async () => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  i.data.attributes.holders.count = null
  i.data.attributes.holders.distribution_percentage = { '11_20': 4, '21_40': 6, rest: 85, top_10: 5 }
  const routes = {
    holderchart: [historyEndingOn(150)] as [unknown],
    holders: [{ error: 'not on plan' }, 403] as [unknown, number],
    search: [{ data: [], included: [] }] as [unknown],
    token: [FIX('jup-token')] as [unknown],
    tokeninfo: [i] as [unknown],
  }
  stub(routes)
  const screen = await show()
  expect(await screen.findByText(/CoinGecko’s holder history disagrees with its own holder shares/)).toBeTruthy()
  expect(screen.queryByText(/^150 holders/)).toBeNull()
  stub({ ...routes, tokeninfo: [{}, 502] })
  await act(async () => {
    await qc.invalidateQueries({ queryKey: ['token-info', JUP] })
  })
  expect(await screen.findByText(/Safety details did not load/)).toBeTruthy()
  expect(screen.queryByText(/^150 holders/)).toBeNull()
})
