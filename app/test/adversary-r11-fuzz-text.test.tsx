/// <reference types="jest" />
// Adversary round 11 (token checker). The real saved JUP answers (src/features/token/data/fixtures) with their
// numbers swapped for edge values at random, all six routes answering. Whatever is on the screen must read as
// numbers: no NaN, exponent form, negative dollars, "1000.0K" style units, or a move of exactly -100%.
// Run: cd app && npx jest test/adversary-r11-fuzz-text.test.tsx --testTimeout=120000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const fx = (n: string) => JSON.parse(JSON.stringify(require(`../src/features/token/data/fixtures/${n}.json`)))

let answers: Record<string, unknown>
global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  const body = answers[path]
  const status = body === undefined ? 404 : 200
  return { json: async () => body ?? { error: 'x' }, ok: status === 200, status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

let seed = 1
const rnd = (n: number) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff
  return seed % n
}
const EDGE = [
  0,
  '0',
  1e-12,
  '1e-9',
  0.000999995,
  0.00999995,
  0.4,
  0.995,
  0.99996,
  1,
  1.004,
  9.9996,
  99.995,
  999.995,
  999.9949,
  49999.999,
  999949.9,
  999950,
  999999.5,
  999999999.99,
  999995000,
  1e12,
  999995000000,
  99999999999999,
  5e14,
  100,
  99.99,
  99.9999,
  50,
  49.96,
  49.9999999,
  '-0',
  0.04,
  0.05,
  99.96,
  -99.96,
  -99.99,
  -50,
  1e7,
]
const pick = () => EDGE[rnd(EDGE.length)]!
const maybe = (p = 50) => rnd(100) < p

const BAD = [
  /NaN|Infinity|undefined|\[object/,
  /\d[eE][+-]?\d/,
  /\$-|-\$/,
  /\$1000\.\dK|\$1000\.\d\dM|\$1000\.\d\dB|\$1000\.\d\dT/,
  /-0\.0%|-0%/,
  /\b-100\.0%/,
  /\bnull\b/,
]
function texts(node: any, out: string[] = []): string[] {
  if (node == null) return out
  if (typeof node === 'string') out.push(node)
  else if (Array.isArray(node)) node.forEach((n) => texts(n, out))
  else {
    if (node.props?.accessibilityLabel) out.push(String(node.props.accessibilityLabel))
    texts(node.children, out)
  }
  return out
}

for (let s = 1; s <= 30; s++) {
  test(`random edge numbers, seed ${s}`, async () => {
    seed = s * 104729
    const token = fx('jup-token')
    const a = token.data.attributes
    if (maybe()) a.price_usd = String(pick())
    if (maybe()) a.total_reserve_in_usd = String(pick())
    if (maybe()) a.volume_usd.h24 = String(pick())
    if (maybe()) a.market_cap_usd = String(pick())
    if (maybe()) a.fdv_usd = String(pick())
    for (const p of token.included) {
      const pa = p.attributes
      if (maybe()) pa.reserve_in_usd = String(pick())
      if (maybe()) pa.volume_usd.h24 = String(pick())
      if (maybe()) pa.price_change_percentage.h24 = String(pick())
      if (maybe()) pa.transactions.h24.buyers = rnd(3) === 0 ? 0 : rnd(500)
      if (maybe()) pa.transactions.h24.sellers = rnd(3) === 0 ? 0 : rnd(500)
    }
    const info = fx('jup-info')
    const h = info.data.attributes.holders
    if (maybe()) h.distribution_percentage.top_10 = String(pick())
    if (maybe()) h.count = [0, 1, 5, 10, 11, 12, 100, 824109][rnd(8)]
    if (maybe()) info.data.attributes.gt_score = pick()
    if (maybe(30)) info.data.attributes.mint_authority = 'yes'
    const chart = fx('jup-chart')
    const factor = Number(['1', '1e-9', '1e-6', '1000', '0.5'][rnd(5)])
    const keep = [42, 41, 36, 24, 13, 12, 11][rnd(7)]!
    chart.data.attributes.ohlcv_list = chart.data.attributes.ohlcv_list
      .slice(0, keep)
      .map((r: number[]) => [
        r[0],
        r[1]! * factor,
        r[2]! * factor,
        r[3]! * factor,
        r[4]! * factor,
        maybe(80) ? r[5] : 0,
      ])
    const holders = fx('docs-pippin-holders')
    holders.data.id = `solana_${JUP}`
    for (const x of holders.data.attributes.holders) {
      if (maybe()) x.percentage = String(pick())
      if (maybe()) x.value = String(pick())
    }
    const hist = fx('docs-pippin-holderchart')
    hist.meta.token.address = JUP
    if (maybe(60))
      hist.data.attributes.token_holders_list = hist.data.attributes.token_holders_list.map(
        ([d, n]: [string, number]) => [d, [0, 1, n, n * 2, 3][rnd(5)]],
      )
    answers = { chart, holderchart: hist, holders, search: { data: [], included: [] }, token, tokeninfo: info }

    await render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}
      >
        <TokenFeatureCheck start={JUP} />
      </QueryClientProvider>,
    )
    // Loaded: the pools list is titled "Some of its pools" when a pool's reserve is unreadable, since the biggest is
    // then not known (adversary r34).
    expect(await screen.findByText(/^(Biggest pools|Some of its pools)/)).toBeTruthy()
    await new Promise((r) => setTimeout(r, 300))
    const all = texts(screen.toJSON())
    for (const t of all)
      for (const re of BAD) expect({ seed: s, text: t }).not.toEqual({ seed: s, text: expect.stringMatching(re) })
  })
}
