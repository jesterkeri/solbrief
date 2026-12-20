/// <reference types="jest" />
// Regression tests for Codex's token checker review, round 2: findings 1 to 8 and 10, built from the reviewer's own
// probes on the real screen and parsers with real saved CoinGecko answers (src/features/token/data/fixtures), changed
// only as each test says. Each asserts the behaviour the finding asks for; all of them fail on 904ee87.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))
process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const R = require('@/features/token/data/token-report')
const { searchText } = require('@/features/token/data/token-api')
const FIX = (file: string) => JSON.parse(JSON.stringify(require(`../src/features/token/data/fixtures/${file}.json`)))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const SOL = 'So11111111111111111111111111111111111111112'
const DAY = 86_400_000
const HOUR = 3_600_000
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
// Each route answers [body, status, x-cache]; the Date header is `now`, so the screen's clock is the answers' clock.
const stub = (routes: Record<string, [unknown, number?, string?]>) => {
  global.fetch = jest.fn(async (u: string) => {
    const route = new URL(u).pathname.split('/').pop()!
    const [body, status = 200, cache = 'HIT'] = routes[route] ?? [{}, 404]
    return {
      headers: {
        get: (k: string) => (k === 'date' ? new Date(now).toUTCString() : k === 'x-cache' ? cache : null),
      },
      json: async () => body,
      ok: status >= 200 && status < 300,
      status,
    }
  }) as unknown as typeof fetch
}
// The saved week, moved so its newest candle started 4 hours before `now`.
const ageChart = () => {
  const chart = FIX('jup-chart')
  const rows = chart.data.attributes.ohlcv_list
  const end = Math.max(...rows.map((x: number[]) => x[0]))
  for (const x of rows) x[0] += (now - 4 * HOUR) / 1000 - end
  return chart
}
// The real JUP safety details with the honeypot check answered and holder shares that add up and pass.
const cleanInfo = () => {
  const i = FIX('jup-info')
  i.data.attributes.is_honeypot = 'no'
  i.data.attributes.holders.distribution_percentage = { '11_20': 15, '21_40': 20, rest: 45, top_10: 20 }
  return i
}

// A complete top-holders list that agrees with cleanInfo's 20% top-10 share: ten wallets of 2% each, in CoinGecko's
// documented row shape. Codex token r6, 3 made a missing list leave the holder check not reported, so the all-clear
// below needs one (setup only, assertions unchanged).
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
const spread = () => {
  const doc = FIX('docs-pippin-holders')
  const row = doc.data.attributes.holders[0]
  doc.data.id = `solana_${JUP}`
  doc.data.attributes.holders = WALLETS.map((address, i) => ({
    ...row,
    address,
    label: null,
    percentage: '2',
    rank: i + 1,
  }))
  return doc
}

test('1: a failed safety refresh drops the earlier answer from the checks and the verdict', async () => {
  const f = FIX('jup-token')
  stub({ holders: [spread()], search: [{ data: [], included: [] }], token: [f], tokeninfo: [cleanInfo()] })
  const screen = await show(JUP)
  await screen.findByText('No warning signs found')
  stub({ holders: [spread()], search: [{ data: [], included: [] }], token: [f], tokeninfo: [{}, 502] })
  await act(async () => {
    await qc.invalidateQueries({ queryKey: ['token-info', JUP] })
  })
  expect(await screen.findByText(/^Safety details did not load/)).toBeTruthy()
  expect(screen.queryByText('No warning signs found')).toBeNull()
  expect(screen.queryByText('No one can mint more')).toBeNull()
})

test('1: the same through Back and Check after the safety details went stale', async () => {
  let phone = now
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => phone)
  try {
    const f = FIX('jup-token')
    stub({ holders: [spread()], search: [{ data: [], included: [] }], token: [f], tokeninfo: [cleanInfo()] })
    const screen = await show()
    await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), JUP)
    await fireEvent.press(screen.getByText('Check'))
    await screen.findByText('No warning signs found')
    phone += 16 * 60 * 1000
    stub({ holders: [spread()], search: [{ data: [], included: [] }], token: [f], tokeninfo: [{}, 502] })
    await fireEvent.press(screen.getByLabelText('Back'))
    await fireEvent.press(screen.getByText('Check'))
    expect(await screen.findByText(/^Safety details did not load/)).toBeTruthy()
    expect(screen.queryByText('No warning signs found')).toBeNull()
  } finally {
    clock.mockRestore()
  }
})

test('1, holders: a failed top-holders refresh drops the earlier list from the checks too (adversary r34)', async () => {
  const f = FIX('jup-token')
  // CoinGecko's documented top-holders example, for this token: 2 wallets with 39.8%, more than the 20% top-10 share.
  const holders = FIX('docs-pippin-holders')
  holders.data.id = `solana_${JUP}`
  stub({ holders: [holders], search: [{ data: [], included: [] }], token: [f], tokeninfo: [cleanInfo()] })
  const screen = await show(JUP)
  expect(await screen.findByText(/CoinGecko’s answers disagree: the largest wallets listed below hold/)).toBeTruthy()
  stub({ holders: [{}, 502], search: [{ data: [], included: [] }], token: [f], tokeninfo: [cleanInfo()] })
  await act(async () => {
    await qc.invalidateQueries({ queryKey: ['token-holders', JUP] })
  })
  expect(await screen.findByText('The top holders did not load')).toBeTruthy()
  expect(screen.queryByText(/the largest wallets listed below hold/)).toBeNull()
  // Per Codex token r3 (1): the failed read does not resolve the disagreement seen before, so the holder check is not
  // reported, never an all-clear.
  expect(await screen.findByText('No warning signs, 1 check not reported')).toBeTruthy()
  // Per Codex token r4 (1): the disagreement the last list showed is still said, without that list.
  expect(screen.getByText(/^The top holders did not load just now, and the last list that did disagreed/)).toBeTruthy()
  expect(screen.queryByText('No warning signs found')).toBeNull()
})

test('2: a search answer that leaves out a pool’s quote token is incomplete, not a pass', () => {
  const f = FIX('bonk-search')
  const pool = f.data[0]
  const original = pool.relationships.base_token.data.id
  const tok = f.included.find((t: { id: string }) => t.id === original)
  pool.relationships.quote_token = { data: { id: original } }
  pool.relationships.base_token = { data: { id: `solana_${SOL}` } }
  pool.attributes.reserve_in_usd = '12000000'
  f.data = [pool]
  f.included = [
    { attributes: { address: SOL, name: 'Wrapped SOL', symbol: 'SOL' }, id: `solana_${SOL}`, type: 'token' },
  ]
  expect(() => R.parseSearch(f, tok.attributes.symbol)).toThrow()
  f.included.push(tok)
  const m = {
    ...R.parseMarket(FIX('jup-token'), JUP),
    coingeckoId: null,
    liquidityUsd: 1_000_000,
    name: tok.attributes.name,
    symbol: tok.attributes.symbol,
  }
  expect(R.lookalike(m, R.parseSearch(f, m.symbol)).tone).toBe('bad')
})

test('2: a clean verdict says the name check covers only the top search results', () => {
  const m = { ...R.parseMarket(FIX('jup-token'), JUP), coingeckoId: null }
  const finding = R.lookalike(m, R.parseSearch(FIX('bonk-search'), 'jup'))
  expect(finding.tone).toBe('good')
  const v = R.verdict(R.checks(m, R.parseInfo(cleanInfo(), JUP), now, finding))
  expect(v.tone).toBe('clear')
  expect(v.detail).toMatch(/name check covers only the top results/)
})

test('3: a top pool left out of the answer means the biggest pool, its move and its chart are not known', async () => {
  const f = FIX('jup-token')
  const before = R.parseMarket(f, JUP)
  const biggest = before.pools[0]
  const smaller = before.pools[1]
  f.included = f.included.filter((p: { attributes: { address: string } }) => p.attributes.address !== biggest.address)
  const m = R.parseMarket(f, JUP)
  expect(m.poolsMissing).toBe(true)
  expect(m.change24h).toBeNull()
  stub({ search: [{ data: [], included: [] }], token: [f], tokeninfo: [cleanInfo()] })
  const screen = await show(JUP)
  await screen.findByText('JUP · Jupiter')
  expect(await screen.findByText(/some of this token’s top pools, so its biggest pool is not known/)).toBeTruthy()
  const calls = (global.fetch as jest.Mock).mock.calls.map(([u]) => String(u))
  expect(calls.some((u) => u.includes(`/chart?pool=${smaller.address}`))).toBe(false)
  expect(screen.queryByText('No rush to sell')).toBeNull()
  expect(screen.queryByText('More sellers than buyers')).toBeNull()
})

test('4: the same pool listed twice with different reserves is not reported, in either order', () => {
  const m = { ...R.parseMarket(FIX('jup-token'), JUP), coingeckoId: null, liquidityUsd: 1_000_000 }
  const f = FIX('bonk-search')
  const first = f.data[0]
  first.attributes.reserve_in_usd = '12000000'
  const again = JSON.parse(JSON.stringify(first))
  again.attributes.reserve_in_usd = '1000000'
  f.data = [first, again]
  const hits = R.parseSearch(f)
  Object.assign(m, { name: hits[0].name, symbol: hits[0].symbol })
  expect(R.lookalike(m, hits).tone).toBe('unknown')
  f.data.reverse()
  expect(R.lookalike(m, R.parseSearch(f)).tone).toBe('unknown')
})

test('4: a namesake with a pool unreported is not reported, even when its reported pools clear 10 times', () => {
  const m = { ...R.parseMarket(FIX('jup-token'), JUP), coingeckoId: null, liquidityUsd: 100_000 }
  expect(R.lookalike(m, [{ ...m, address: SOL, liquidityUsd: 1_200_000, unreported: true }]).tone).toBe('unknown')
})

test('5: an impossible holder count is not the holder trend’s headline either', async () => {
  const info = cleanInfo()
  Object.assign(info.data.attributes.holders, {
    count: 25,
    distribution_percentage: { '11_20': 20, '21_40': 15, rest: 20, top_10: 45 },
    last_updated: new Date(now).toISOString(),
  })
  const history = FIX('docs-pippin-holderchart')
  history.meta.token.address = JUP
  history.data.attributes.token_holders_list = [
    [new Date(now - DAY).toISOString(), 24],
    [new Date(now).toISOString(), 25],
  ]
  stub({ holderchart: [history], search: [{ data: [], included: [] }], token: [FIX('jup-token')], tokeninfo: [info] })
  const screen = await show(JUP)
  expect(await screen.findByText(/disagrees with its own holder shares, so no trend is shown/)).toBeTruthy()
  expect(screen.queryByText(/^25 holders/)).toBeNull()
})

test('6: a chart with its peak candle missing does not claim a 7-day high or draw across the gap', async () => {
  const chart = ageChart()
  const full = R.chartStats(R.parseChart(chart, JUP), now)
  const p = chart.data.attributes.ohlcv_list.findIndex((r: number[]) => r[2] === full.high)
  chart.data.attributes.ohlcv_list.splice(p, 1)
  expect(R.chartStats(R.parseChart(chart, JUP), now).gapped).toBe(true)
  stub({ chart: [chart], search: [{ data: [], included: [] }], token: [FIX('jup-token')], tokeninfo: [cleanInfo()] })
  const screen = await show(JUP)
  expect(
    await screen.findByText(/history for this pool is missing, so its line and its 7-day high are not shown/),
  ).toBeTruthy()
  expect(screen.queryByText(/The ring marks/)).toBeNull()
  expect(screen.queryByText(/below its 7-day high/)).toBeNull()
})

test('7: the chart’s last close is dated, never called the price now, even after a 50% move', async () => {
  const chart = ageChart()
  const f = FIX('jup-token')
  f.data.attributes.price_usd = String(chart.data.attributes.ohlcv_list[0][4] * 0.5)
  stub({ chart: [chart], search: [{ data: [], included: [] }], token: [f], tokeninfo: [cleanInfo()] })
  const screen = await show(JUP)
  expect(await screen.findByText(/^Last 4-hour close \$/)).toBeTruthy()
  expect(screen.queryByText(/^Now \$/)).toBeNull()
})

test('8: the 24 h volume ends with the newest closed candle, and says when', () => {
  const cs = R.parseChart(ageChart(), JUP)
  const last = cs[cs.length - 1].t
  const s = R.chartStats(cs, last + 8 * HOUR - 1000)
  expect(s.volumeTo).toBe(last + 4 * HOUR)
  expect(s.volume24h).toBe(cs.slice(-6).reduce((n: number, c: { volume: number }) => n + c.volume, 0))
})

test('8: an open candle is left out, so a steady pool reads as an average day', () => {
  const d = 4 * HOUR
  const cs = Array.from({ length: 42 }, (_, i) => ({
    close: 1,
    high: 1,
    t: now - (41 - i) * d,
    volume: i === 41 ? 1 : 100,
  }))
  const s = R.chartStats(cs, now + 1000)
  expect(s.volumeTo).toBe(now)
  expect(s.volume24h).toBe(600)
  expect(s.volumeRatio).toBeCloseTo(1, 8)
})

test('8: the screen names the end of the 24 hours it counts', async () => {
  stub({
    chart: [ageChart()],
    search: [{ data: [], included: [] }],
    token: [FIX('jup-token')],
    tokeninfo: [cleanInfo()],
  })
  const screen = await show(JUP)
  expect(await screen.findByText(/traded in the 24 hours to 12:00 UTC, 19 Dec/)).toBeTruthy()
})

test('10: a search needs two letters or numbers, not two characters', () => {
  expect(searchText('A!')).toBeNull()
  expect(searchText('ab')).toBe('ab')
})
