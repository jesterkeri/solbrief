/// <reference types="jest" />
// Adversary round 33 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number" and
// "Missing or contradictory data is 'not reported'". The safety details give a holder count and how the supply splits:
// top 10 wallets, wallets 11-20, wallets 21-40 and "rest" (every wallet past the 40th). 20% held past the 40th wallet
// means at least 41 wallets hold the token, so a count of 25 beside it is impossible. checks() already treats it so
// (parseInfo walletsAtLeast: 41, "holderCount < walletsAtLeast" -> Holder concentration "not reported", adversary r23),
// but the Market table still prints "Holders 25" as a fact, the same gap as round 22 (a count of 0 printed in the
// Market table while the check called it not reported) and round 15 (a count below the wallets listed).
// Real saved JUP answers (jup-token.json, jup-info.json, 18 Dec 2026), changed only here: the holders block.
// Run: cd app && npx jest test/adversary-r33-holder-count-vs-buckets-row.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const info = JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-info.json')))
info.data.attributes.holders = {
  count: 25,
  distribution_percentage: { top_10: '45', '11_20': '25', '21_40': '10', rest: '20' },
  last_updated: '2026-12-18T21:29:50Z',
}

const routes: Record<string, { status: number; body?: unknown }> = {
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: info, status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a holder count of 25 is not printed in the Market table beside 20% held past the 40th wallet', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  // The check says it is not reported, as round 23 intends.
  expect(await screen.findByText('Holder concentration')).toBeTruthy()
  expect(await screen.findByText('Liquidity, all pools')).toBeTruthy()
  // The table row's value for "Holders" is the bare text "25".
  expect(screen.queryAllByText('25').map((n) => String(n.props.children))).toEqual([])
})
