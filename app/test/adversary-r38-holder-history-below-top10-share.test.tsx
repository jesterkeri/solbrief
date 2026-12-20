/// <reference types="jest" />
// Adversary r38: the holder history's newest count is checked against the shares' bucket floor (11, 21 or 41 wallets) but
// not against the top-10 share. When the summary gives no holder count, a history ending on 150 holders is shown as the
// trend even though the same answer's top-10 share (5%) needs at least 1000/5 = 200 holders (the 10 largest wallets
// cannot hold less than an even split of the supply: the rule holderCountImpossible applies to the summary's count).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, waitFor } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))
process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const FIX = (file: string) => JSON.parse(JSON.stringify(require(`../src/features/token/data/fixtures/${file}.json`)))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const now = Date.parse('2026-12-19T12:00:00.000Z')

let qc: QueryClient
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
})
afterEach(() => qc.clear())
const show = (start?: string) =>
  render(
    <QueryClientProvider client={qc}>
      <TokenFeatureCheck start={start} />
    </QueryClientProvider>,
  )
const stub = (routes: Record<string, [unknown, number?]>) => {
  global.fetch = jest.fn(async (u: string) => {
    const route = new URL(u).pathname.split('/').pop()!
    const [body, status = 200] = routes[route] ?? [{}, 404]
    const headers: Record<string, string> = { date: new Date(now).toUTCString(), 'x-cache': 'MISS' }
    return {
      headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
      json: async () => body,
      ok: status >= 200 && status < 300,
      status,
    }
  }) as unknown as typeof fetch
}
const infoWith = (top10: number, next10: number, next20: number, rest: number) => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  i.data.attributes.holders.count = null
  i.data.attributes.holders.distribution_percentage = { '11_20': next10, '21_40': next20, rest, top_10: top10 }
  return i
}
const historyEndingOn = (last: number) => {
  const h = FIX('docs-pippin-holderchart')
  h.meta.token.address = JUP
  const today = Math.floor(now / 86_400_000) * 86_400_000
  h.data.attributes.token_holders_list = [
    [new Date(today - 86_400_000).toISOString(), last - 30],
    [new Date(today).toISOString(), last],
  ]
  return h
}
const notOnPlan: [unknown, number] = [{ error: 'not on plan' }, 403]
const noSearch: [unknown] = [{ data: [], included: [] }]

test('a holder history ending on 150 holders, when the same token top-10 share (5%) needs at least 200, shows no trend', async () => {
  stub({
    holderchart: [historyEndingOn(150)],
    holders: notOnPlan,
    search: noSearch,
    token: [FIX('jup-token')],
    tokeninfo: [infoWith(5, 4, 6, 85)],
  })
  const screen = await show(JUP)
  await waitFor(() =>
    expect(screen.queryByText(/^150 holders/) ?? screen.queryByText(/no trend is shown/)).toBeTruthy(),
  )
  expect(screen.queryByText(/^150 holders/)).toBeNull()
})

test('control: the same history ending on 250 holders shows its trend', async () => {
  stub({
    holderchart: [historyEndingOn(250)],
    holders: notOnPlan,
    search: noSearch,
    token: [FIX('jup-token')],
    tokeninfo: [infoWith(5, 4, 6, 85)],
  })
  const screen = await show(JUP)
  expect(await screen.findByText(/^250 holders, up /)).toBeTruthy()
})
