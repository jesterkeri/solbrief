/// <reference types="jest" />
// Adversary round 19 (token checker). Spec: "Real data or a clear error; never a made-up, rounded-away, impossible or
// wrongly labelled number." A rugged or dead pool really does hold dust: CoinGecko sends reserve_in_usd and volume
// strings like "0.004". usd() (token-report.ts) prints every amount under $1,000 with toFixed(2), so $0.004 is shown
// as "$0.00": the screen says "$0.00 of it sits in all its pools" and "$0.00 traded in the last 24 h, 1.0x an average
// day" about money that is not zero (a ratio of nothing is meaningless). Rounds 4, 10 and 15 closed the same hole
// for $0.40, a holder's 0.004% and the percent move; the dollar figures were left.
// Built from the saved JUP answers (jup-token.json, jup-info.json, jup-chart.json, 18 Dec 2026) and CoinGecko's
// documented top-holders example (docs-pippin-holders.json): only the dollar amounts are scaled down to dust.
// Run: cd app && npx jest test/adversary-r19-dust-rounded-to-zero-dollars.test.tsx --testTimeout=60000 --maxWorkers=3
// Wording per Codex token r2 (7, 8): the close is dated, and the day's volume names when its 24 hours end.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

import { freshChart } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
const FIX = (n: string) => require(`../src/features/token/data/fixtures/${n}`)

const token = copy(FIX('jup-token.json'))
token.included = token.included.slice(0, 1)
// The top-pools list keeps only that pool too: a pool listed but left out of the answer is read as missing since
// Codex token r2 (3), which would hide the week this test reads.
token.data.relationships.top_pools.data = token.data.relationships.top_pools.data.filter(
  (p: { id: string }) => p.id === token.included[0].id,
)
token.included[0].attributes.reserve_in_usd = '0.004'
token.included[0].attributes.volume_usd.h24 = '0.003'
token.data.attributes.total_reserve_in_usd = '0.004'
token.data.attributes.volume_usd.h24 = '0.003'

const chart = freshChart(FIX('jup-chart.json')) as { data: { attributes: { ohlcv_list: number[][] } } }
// Every candle's volume scaled to a fraction of a cent: the whole week trades under a cent.
chart.data.attributes.ohlcv_list = chart.data.attributes.ohlcv_list.map((r) => [...r.slice(0, 5), r[5]! * 1e-9])

const holders = copy(FIX('docs-pippin-holders.json'))
holders.data.id = `solana_${JUP}`
holders.data.attributes.holders[0].value = '0.004'

const routes: Record<string, { status: number; body?: unknown }> = {
  chart: { body: chart, status: 200 },
  holders: { body: holders, status: 200 },
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: token, status: 200 },
  tokeninfo: { body: FIX('jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('dust dollar amounts are not printed as $0.00', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()
  expect(await screen.findByText(/^Wallet 1 · /)).toBeTruthy()
  expect(await screen.findByText(/traded in the 24 hours to /)).toBeTruthy()
  const zeros = screen
    .queryAllByText(/\$0\.00(?![0-9])/)
    .map((n) => (Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children)))
  expect(zeros).toEqual([])
})
