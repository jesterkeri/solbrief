/// <reference types="jest" />
// Adversary round 24 (token checker). Spec: "Missing or contradictory data is 'not reported'". r5 covers the list
// holding MORE than the summary's top-10 share. The mirror is as contradictory: the safety answer says the 10 largest
// wallets hold 64.7354% (real saved JUP answer), but the top-10 list on the same screen names 10 wallets that together
// hold 15%. Both describe the same ten wallets, so one is wrong and which is not known; the screen still prints
// "A few wallets hold most of it ... 64.7%" as a warning sign, a number its own list contradicts.
// Holder rows use CoinGecko's documented shape (docs-pippin-holders.json), re-addressed to JUP, ten wallets of 1.5%.
// Run: cd app && npx jest test/adversary-r24-holders-list-far-below-top10.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const copy = (x: unknown) => JSON.parse(JSON.stringify(x))
const info = copy(require('../src/features/token/data/fixtures/jup-info.json'))
info.data.attributes.is_honeypot = 'no'
const token = copy(require('../src/features/token/data/fixtures/jup-token.json'))
const DOC = copy(require('../src/features/token/data/fixtures/docs-pippin-holders.json'))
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
const row = DOC.data.attributes.holders[0]
DOC.data.id = `solana_${JUP}`
DOC.data.attributes.holders = WALLETS.map((address, i) => ({
  ...row,
  address,
  label: null,
  percentage: '1.5',
  rank: i + 1,
  value: '1000',
}))

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: { error: 'not found' }, status: 404 },
  holderchart: { body: { error: 'not found' }, status: 404 },
  holders: { body: DOC, status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: info, status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a top-10 share of 64.7% beside a top-10 list adding to 15% is not printed as a warning', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect((await screen.findAllByText('1.50% · $1.0K')).length).toBe(10)
  expect(await screen.findByText(/^(No warning signs|\d+ warning signs?|Not enough data)/)).toBeTruthy()
  expect(screen.queryByText('A few wallets hold most of it')).toBeNull()
})
