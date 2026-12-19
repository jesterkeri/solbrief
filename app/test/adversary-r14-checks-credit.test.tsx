/// <reference types="jest" />
// Adversary round 14 (token checker). Spec: "A CoinGecko credit sits beside every section showing its data." (CoinGecko's
// attribution guide, quoted in coingecko-credit.tsx: "placed next to the data".) The "What the data shows" section is the
// verdict and eight checks, all read from CoinGecko, and between its title and the next section's title ("Last 7 days")
// there is no credit: the only credits are inside Last 7 days, inside Holders, and one after Market.
// Real saved answers: jup-token / jup-info / jup-chart / bonk-search; holders from CoinGecko's documentation example
// (docs-pippin-*), re-addressed to JUP.
// Run: cd app && npx jest test/adversary-r14-checks-credit.test.tsx --testTimeout=60000 --maxWorkers=3
// Wording per Codex token r2 (7, 8): the close is dated, and the day's volume names when its 24 hours end.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import { freshChart, freshHolderChart, infoCounting } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const D = '../src/features/token/data/fixtures/'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const holders = JSON.parse(JSON.stringify(require(D + 'docs-pippin-holders.json')))
holders.data.id = `solana_${JUP}`
const holderchart = freshHolderChart(require(D + 'docs-pippin-holderchart.json'), JUP)
const ROUTES: Record<string, unknown> = {
  chart: freshChart(require(D + 'jup-chart.json')),
  holderchart,
  holders,
  search: require(D + 'bonk-search.json'),
  token: require(D + 'jup-token.json'),
  tokeninfo: infoCounting(require(D + 'jup-info.json'), 52_865),
}
global.fetch = jest.fn(async (url: string) => {
  const b = ROUTES[new URL(url).pathname.replace('/coingecko/', '')]
  return { json: async () => b ?? {}, ok: !!b, status: b ? 200 : 404 }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

function texts(n: any, out: string[] = []): string[] {
  if (typeof n === 'string') out.push(n)
  else if (n) (n.children ?? []).forEach((c: any) => texts(c, out))
  return out
}

test('the checks section has the CoinGecko credit beside it, not only the sections after it', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
  expect(await screen.findByText(/holders, /)).toBeTruthy()
  await screen.findByText(/traded in the 24 hours to /)
  const all = texts(screen.toJSON())
  const from = all.indexOf('What the data shows')
  const to = all.indexOf('Last 7 days')
  expect(from).toBeGreaterThan(-1)
  expect(to).toBeGreaterThan(from)
  expect(all.slice(from, to).filter((t) => t === 'Powered by CoinGecko API')).toHaveLength(1)
})
