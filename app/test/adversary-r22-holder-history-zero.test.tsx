/// <reference types="jest" />
// Adversary round 22 (token checker). Spec: "Real data or a clear error; never a made-up, rounded-away, impossible or
// wrongly labelled number" and "Holders ... the holder count's trend over 30 days". The safety details (saved JUP
// answer) count 824,109 holders. A holder history whose daily points end on 0 (a snapshot CoinGecko failed to fill)
// passes round 16's guard, which only compares counts above zero, so the screen writes "0 holders, down 100.0% in 29
// days" for a token it also says has 824,109 holders.
// Shape from the saved CoinGecko documentation example (fixtures/docs-pippin-holderchart.json), re-addressed to JUP.
// Run: cd app && npx jest test/adversary-r22-holder-history-zero.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const DAY_MS = 86_400_000
const holderChart = JSON.parse(
  JSON.stringify(require('../src/features/token/data/fixtures/docs-pippin-holderchart.json')),
)
holderChart.meta.token.address = JUP
const today = Math.floor(Date.now() / DAY_MS) * DAY_MS
holderChart.data.attributes.token_holders_list = Array.from({ length: 30 }, (_, i) => [
  new Date(today - (29 - i) * DAY_MS).toISOString(),
  i === 29 ? 0 : 824_109 - i * 10,
])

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

test('a holder history ending on 0 is not written as the holder count beside details that count 824,109', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/Top holders: Not available/)).toBeTruthy()
  expect(await screen.findByText('824,109')).toBeTruthy()
  const said = screen.queryAllByText(/ holders, (up|down|about the same|from) /).map((n) => String(n.props.children))
  expect(said).toEqual([])
})
