/// <reference types="jest" />
// Adversary round 16 (token checker). Spec: "Holders (CoinGecko Analyst plan): ... the holder count's trend over
// 30 days" and "Real data or a clear error; never a ... wrongly labelled number". Round 15 made a chart whose newest
// candle is old say nothing about "now". The holder history has no such guard: when CoinGecko's holder snapshots for a
// token stopped months ago, the answer is still 200 with 30 daily points (the last 30 days it has), and the screen
// writes "52,865 holders, up 0.1% in 29 days" as if that were the count today and the trend of the last 30 days.
// Shape and counts from the saved CoinGecko documentation example (fixtures/docs-pippin-holderchart.json), with the
// token address of the saved JUP answers and the 30 daily points moved to end 200 days ago.
// Run: cd app && npx jest test/adversary-r16-stale-holder-history.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const DAY_MS = 86_400_000
const saved = require('../src/features/token/data/fixtures/docs-pippin-holderchart.json')
const [first, second] = saved.data.attributes.token_holders_list as [string, number][]
const holderChart = JSON.parse(JSON.stringify(saved))
holderChart.meta.token.address = JUP
const endingAgo = (days: number) => {
  const end = Date.now() - days * DAY_MS
  holderChart.data.attributes.token_holders_list = Array.from({ length: 30 }, (_, i) => [
    new Date(end - (29 - i) * DAY_MS).toISOString(),
    Math.round(first![1] + ((second![1] - first![1]) * i) / 29),
  ])
}

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: { error: 'not found' }, status: 404 },
  holderchart: { body: holderChart, status: 200 },
  holders: { body: { error: 'not on plan' }, status: 403 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

const open = async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  // Wait until the Holders section has settled on its answer (it shows the plan notice for the top-holders list).
  expect(await screen.findByText(/Top holders: Not available/)).toBeTruthy()
}
const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))

test('a holder history whose newest point is 200 days old is not written as the holder count and trend now', async () => {
  endingAgo(200)
  await open()
  expect(said(/ holders, (up|down|about the same|from) /)).toEqual([])
})

// Control for the Market row: the safety details (jup-info.json) count 824,109 holders. A history ending today that
// counts 52,865 is the other answer's number for the same thing, 15 times smaller, on the same screen.
test('two different holder counts for the same token are not both written on the screen', async () => {
  endingAgo(0)
  await open()
  const counts = [...said(/^[\d,]+ holders, /), ...said(/^[\d,]+$/)].filter(
    (t) => t === '824,109' || /^52,865 /.test(t),
  )
  expect(counts).toHaveLength(1)
})
