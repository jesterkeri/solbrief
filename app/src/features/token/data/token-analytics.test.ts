// The token checker's analytics and look-alike check, on real CoinGecko answers saved 2026-12-18 from the public
// GeckoTerminal API (same schema as the paid /onchain routes): pengu-search.json, trump-search.json, jup-chart.json,
// jup-token.json. Top holders and the holder chart are paid only, so their files are CoinGecko's own documented
// examples (docs-pippin-*.json, from docs.coingecko.com top-token-holders and token-holders-chart pages).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  chartStats,
  checks,
  COPY_RATIO,
  holderTrend,
  lookalike,
  MIN_CANDLES,
  parseChart,
  parseHolderChart,
  parseHolders,
  parseMarket,
  parseSearch,
  type TokenMarket,
} from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const PIPPIN = 'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump'
const PENGU = '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv'
const PENGU_COPY = 'DUKWSouWpba51dfwdQMv4yc8jwPHv7SsRTKPcvaCFMS4'
const TRUMP_COPY = '2sBuoxMVP2NpPY77dE3bwNguqxkFXmLVKJvDeVFqpump'

// A market answer for `address` as the search saw it: the real JUP answer with only identity and liquidity changed.
function as(hits: ReturnType<typeof parseSearch>, address: string, coingeckoId: string | null): TokenMarket {
  const h = hits.find((x) => x.address === address)!
  const m = parseMarket(load('jup-token.json'), JUP)
  return {
    ...m,
    address,
    coingeckoId,
    liquidityUsd: h.liquidityUsd,
    name: h.name,
    pools: [{ ...m.pools[0]!, reserveUsd: h.liquidityUsd }],
    symbol: h.symbol,
  }
}

test('search hits carry the CoinGecko listing id when the token has one', () => {
  const hits = parseSearch(load('pengu-search.json'))
  assert.equal(hits.find((h) => h.address === PENGU)?.coingeckoId, 'pudgy-penguins')
  assert.equal(hits.find((h) => h.address === PENGU_COPY)?.coingeckoId, null)
})

test('the real PENGU copy (same name, unlisted, a small pool) is flagged; the real PENGU is not', () => {
  const hits = parseSearch(load('pengu-search.json'))
  const copy = lookalike(as(hits, PENGU_COPY, null), hits)
  assert.equal(copy.tone, 'bad')
  assert.match(copy.detail, /2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv/)
  assert.match(copy.detail, /right address/)
  assert.equal(lookalike(as(hits, PENGU, 'pudgy-penguins'), hits).tone, 'good')
})

test('the real Trumpcoin, which shares the TRUMP symbol, is flagged as a possible copy', () => {
  const hits = parseSearch(load('trump-search.json'))
  assert.equal(lookalike(as(hits, TRUMP_COPY, null), hits).title, 'May be a copy of another token')
})

test('a bigger namesake does not make a listed token a copy, and a small namesake makes nothing', () => {
  const hits = parseSearch(load('pengu-search.json'))
  assert.equal(lookalike(as(hits, PENGU_COPY, 'some-listed-coin'), hits).tone, 'good')
  const near = hits.map((h) =>
    h.address === PENGU
      ? { ...h, liquidityUsd: hits.find((x) => x.address === PENGU_COPY)!.liquidityUsd! * (COPY_RATIO - 1) }
      : h,
  )
  assert.equal(lookalike(as(near, PENGU_COPY, null), near).tone, 'good')
})

test('no search result is "not reported", and the check joins the list and the verdict count', () => {
  const hits = parseSearch(load('pengu-search.json'))
  const m = as(hits, PENGU_COPY, null)
  assert.equal(lookalike(m, null).tone, 'unknown')
  const cs = checks(m, null, Date.parse('2026-12-18T22:30:00Z'), lookalike(m, hits))
  assert.equal(cs[cs.length - 1]!.title, 'May be a copy of another token')
})

test('in a pool where the token is the quote, its buyers are the pool’s sellers', () => {
  const body = load('jup-token.json')
  const pool = body.included.find((p: any) => p.type === 'pool')
  const rel = pool.relationships
  ;[rel.base_token, rel.quote_token] = [rel.quote_token, rel.base_token]
  pool.attributes.transactions.h24 = { ...pool.attributes.transactions.h24, buyers: 7, sellers: 40, unique_traders: 45 }
  const p = parseMarket(body, JUP).pools.find((x) => x.address === pool.attributes.address)!
  assert.deepEqual([p.buyers24h, p.sellers24h, p.change24h], [40, 7, null])
  rel.quote_token = { data: { id: 'solana_other', type: 'token' } }
  // A pool that names neither side as this token is not its pool at all (Codex token r1, 1), so it is left out.
  assert.equal(
    parseMarket(body, JUP).pools.find((x) => x.address === pool.attributes.address),
    undefined,
  )
})

test('the real JUP chart: 42 candles of 4 hours, oldest first, priced in JUP', () => {
  const cs = parseChart(load('jup-chart.json'), JUP)
  assert.equal(cs.length, 42)
  assert.ok(cs.every((c, i) => i === 0 || c.t - cs[i - 1]!.t === 4 * 3_600_000))
  const s = chartStats(cs)!
  assert.equal(s.high, Math.max(...cs.map((c) => c.high)))
  assert.equal(s.last, cs[41]!.close)
  assert.ok(s.fromHighPct <= 0 && s.fromHighPct > -100)
  assert.ok(s.volumeRatio !== null && s.volumeRatio > 0)
})

test('a chart for another token, or in the wrong shape, is refused', () => {
  assert.throws(() => parseChart(load('jup-chart.json'), PENGU), /expected shape/)
  for (const bad of [null, {}, { data: { attributes: {} }, meta: { base: { address: JUP } } }])
    assert.throws(() => parseChart(bad, JUP), /expected shape/)
})

test('impossible candles are dropped, repeats kept once, and too short a history gives no stats', () => {
  const body = load('jup-chart.json')
  const list = body.data.attributes.ohlcv_list
  list[0] = [list[0][0], 0, 1, 0, 1, 5]
  list[1] = [list[1][0], 1, 0.5, 1, 1, 5]
  list[2] = [list[2][0], 1, 1, 1, 1, -5]
  list[3] = ['x', 1, 1, 1, 1, 1]
  list.push(list[10])
  assert.equal(parseChart(body, JUP).length, 38)
  const short = parseChart(load('jup-chart.json'), JUP).slice(0, MIN_CANDLES - 1)
  assert.equal(chartStats(short), null)
})

test('a week with no trading before today has no volume ratio, never a division by zero', () => {
  const cs = parseChart(load('jup-chart.json'), JUP).map((c, i, all) => (i < all.length - 6 ? { ...c, volume: 0 } : c))
  assert.equal(chartStats(cs)!.volumeRatio, null)
})

test('top holders from CoinGecko’s documented example, for that token only', () => {
  const r = parseHolders(load('docs-pippin-holders.json'), PIPPIN)
  assert.deepEqual(r.holders[0], {
    address: 'u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w',
    label: 'Wallet 1',
    pct: 31.0041,
    valueUsd: 6157733.22,
  })
  assert.equal(r.holders[1]!.label, null)
  assert.equal(r.updatedAt, '2026-05-28T03:21:51.545Z')
  assert.throws(() => parseHolders(load('docs-pippin-holders.json'), JUP), /expected shape/)
  const odd = load('docs-pippin-holders.json')
  odd.data.attributes.holders[0].percentage = '140'
  odd.data.attributes.holders[1].address = null
  const o = parseHolders(odd, PIPPIN)
  assert.deepEqual([o.holders.length, o.holders[0]!.pct], [1, null])
})

test('holder history from CoinGecko’s documented example, for that token only', () => {
  const ps = parseHolderChart(load('docs-pippin-holderchart.json'), PIPPIN)
  assert.deepEqual(
    ps.map((p) => p.count),
    [52790, 52865],
  )
  const t = holderTrend(ps)!
  assert.deepEqual([t.from, t.to, t.days], [52790, 52865, 1])
  assert.ok(Math.abs(t.pct! - 0.1420723622) < 1e-6)
  assert.throws(() => parseHolderChart(load('docs-pippin-holderchart.json'), JUP), /expected shape/)
  assert.equal(holderTrend(ps.slice(0, 1)), null)
})
