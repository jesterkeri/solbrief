// Regression tests for Codex's token checker review, round 1 (app data side). Each names its finding.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  type Candle,
  chartStats,
  checks,
  holderHistoryProblem,
  infoChecks,
  liquidityText,
  lookalike,
  marketMissing,
  parseHolders,
  parseInfo,
  parseMarket,
  parseSearch,
  type TokenMarket,
  verdict,
} from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const WSOL = 'So11111111111111111111111111111111111111112'
const NOW = Date.parse('2026-12-18T22:30:00Z')
const HOUR = 3_600_000

const market = (over: Partial<TokenMarket> = {}): TokenMarket => ({
  address: 'A',
  change24h: null,
  coingeckoId: null,
  fdvUsd: null,
  liquidityUsd: 1_000_000,
  marketCapUsd: null,
  name: 'Abc',
  pools: [],
  priceUsd: 1,
  symbol: 'ABC',
  volume24h: null,
  ...over,
})

test('1: an included pool that is not one of the token’s top pools never reaches the report', () => {
  const body = load('jup-token.json')
  const before = parseMarket(body, JUP).pools.map((p) => p.address)
  const pool = (id: string, base: string, reserve: string) => ({
    attributes: { address: id, name: `${id} / SOL`, reserve_in_usd: reserve, volume_usd: { h24: reserve } },
    id: `solana_${id}`,
    relationships: { base_token: { data: { id: `solana_${base}` } }, quote_token: { data: { id: `solana_${WSOL}` } } },
    type: 'pool',
  })
  // Unrelated and bigger; and one that names JUP but is not in top_pools.
  body.included.push(pool('BIGPOOL', 'SOMEONEELSE', '999999999'), pool('NOTLISTED', JUP, '888888888'))
  // A top pool listed twice, the second time with another reserve.
  body.included.push({ ...body.included[0], attributes: { ...body.included[0].attributes, reserve_in_usd: '7' } })
  const after = parseMarket(body, JUP).pools.map((p) => p.address)
  assert.deepEqual(after, before)
})

test('2: a launchpad block that is there but unreadable is unknown, never "no launchpad"', () => {
  for (const odd of ['unknown', 7, true, []]) {
    const body = load('jup-info.json')
    body.data.attributes.launchpad_details = odd
    const i = parseInfo(body, JUP)
    assert.equal(i.bondingCurve, null, JSON.stringify(odd))
    assert.ok(infoChecks(i).some((c) => c.title === 'Launchpad state' && c.tone === 'unknown'))
  }
  const none = load('jup-info.json')
  none.data.attributes.launchpad_details = null
  assert.equal(parseInfo(none, JUP).bondingCurve, false)
})

test('3: only plain decimals are numbers; "0x10000" is not $65,536 of liquidity', () => {
  const read = (v: unknown) => {
    const body = load('jup-token.json')
    body.data.attributes.total_reserve_in_usd = v
    body.included = []
    return parseMarket(body, JUP).liquidityUsd
  }
  for (const bad of ['0x10000', '0b11', '0o17', 'Infinity', '1_000', '', ' ', '12abc', '--1'])
    assert.equal(read(bad), null, bad)
  assert.equal(read(' 125000.5 '), 125000.5)
  assert.equal(read('1.5e5'), 150000)
  assert.equal(read('.5'), 0.5)
  assert.equal(read(125000), 125000)
})

test('4: a token found only on the quote side can be picked by the name searched', () => {
  const body = {
    data: [
      {
        attributes: { reserve_in_usd: '5000' },
        id: 'solana_P1',
        relationships: { base_token: { data: { id: `solana_${WSOL}` } }, quote_token: { data: { id: 'solana_FOO' } } },
      },
    ],
    included: [
      { attributes: { address: WSOL, name: 'Wrapped SOL', symbol: 'SOL' }, type: 'token' },
      { attributes: { address: 'FOO', name: 'Foo Token', symbol: 'FOO' }, type: 'token' },
    ],
  }
  assert.deepEqual(
    parseSearch(body, 'foo').map((h) => h.address),
    [WSOL, 'FOO'],
  )
  // Not what was searched: the quote token is not a hit.
  assert.deepEqual(
    parseSearch(body, 'sol').map((h) => h.address),
    [WSOL],
  )
})

test('4: a clean name check says it is about the top results of the search', () => {
  const c = lookalike(market(), [])
  assert.equal(c.tone, 'good')
  assert.match(c.detail, /top results of CoinGecko’s pool search/)
})

test('5: a pool listed twice in a search counts once, so it never invents a 10x namesake', () => {
  const body = load('bonk-search.json')
  const first = parseSearch(body)
  body.data.push(body.data[0])
  const twice = parseSearch(body)
  assert.deepEqual(
    twice.map((h) => [h.address, h.liquidityUsd]),
    first.map((h) => [h.address, h.liquidityUsd]),
  )
})

// 42 candles of 4 hours, oldest first, ending 1 hour before NOW, each trading 1.
const week = (): Candle[] =>
  Array.from({ length: 42 }, (_, i) => ({ close: 1, high: 1, t: NOW - HOUR - (41 - i) * 4 * HOUR, volume: 1 }))

test('6: a candle dated after now is not the newest close', () => {
  const cs = [...week(), { close: 999, high: 999, t: NOW + 8 * HOUR, volume: 500 }]
  const s = chartStats(cs, NOW)!
  assert.equal(s.last, 1)
  assert.equal(s.high, 1)
  assert.equal(s.volume24h, 6)
})

test('6: a day with a candle missing has no "last 24 h" volume; gaps before it have no average', () => {
  const partial = week()
  partial.splice(39, 1)
  assert.equal(chartStats(partial, NOW)!.volume24h, null)
  const gap = week()
  gap.splice(5, 1)
  const s = chartStats(gap, NOW)!
  assert.equal(s.volume24h, 6)
  assert.equal(s.volumeRatio, null)
  // The complete week still compares.
  assert.equal(chartStats(week(), NOW)!.volumeRatio, 1)
})

test('6: a holder count dated after today gives no trend', () => {
  const ps = [
    { count: 100, t: NOW - 20 * 24 * HOUR },
    { count: 120, t: NOW - 24 * HOUR },
    { count: 200, t: NOW + 2 * 24 * HOUR },
  ]
  assert.match(holderHistoryProblem(ps, NOW, null) ?? '', /after today/)
})

test('9: without the market answer the safety warnings still count', () => {
  const body = load('jup-info.json')
  body.data.attributes.freeze_authority = 'yes'
  const cs = [...infoChecks(parseInfo(body, JUP)), ...marketMissing()]
  assert.ok(cs.some((c) => c.title === 'Tokens can be frozen' && c.tone === 'bad'))
  assert.equal(verdict(cs).tone, 'bad')
  assert.deepEqual(
    marketMissing().map((c) => [c.title, c.tone]),
    [
      ['Liquidity', 'unknown'],
      ['Pool age', 'unknown'],
      ['Buyers and sellers', 'unknown'],
      ['Name copies', 'unknown'],
    ],
  )
})

test('10: ten wallets that each bought and sold are too few, not twenty traders', () => {
  const pool = {
    address: 'P',
    buyers24h: 10,
    change24h: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    name: 'A / SOL',
    reserveUsd: 1,
    sellers24h: 10,
    traders24h: 10,
    volume24h: 1,
  }
  const row = checks(market({ pools: [pool] }), null, NOW).find((c) => c.title === 'Too few buyers and sellers')
  assert.ok(row)
  assert.equal(row.tone, 'unknown')
  assert.match(row.detail, /10 different wallets/)
  // The market answer's own count.
  const body = load('jup-token.json')
  const p = body.included[0]
  p.attributes.transactions.h24 = { ...p.attributes.transactions.h24, buyers: 10, sellers: 10, unique_traders: 10 }
  const parsed = parseMarket(body, JUP).pools.find((x) => x.address === p.attributes.address)!
  assert.equal(parsed.traders24h, 10)
})

test('11: a wallet listed twice is one row; different shares for it are not reported', () => {
  const body = load('docs-pippin-holders.json')
  const address = String(body.data.id).replace(/^solana_/, '')
  const n = parseHolders(body, address).holders.length
  body.data.attributes.holders.push({ ...body.data.attributes.holders[0] })
  const same = parseHolders(body, address).holders
  assert.equal(same.length, n)
  assert.equal(same[0]!.pct, parseHolders(load('docs-pippin-holders.json'), address).holders[0]!.pct)
  body.data.attributes.holders.push({ ...body.data.attributes.holders[0], percentage: '1.5' })
  const clash = parseHolders(body, address).holders
  assert.equal(clash.length, n)
  assert.equal(clash[0]!.pct, null)
})

test('13: $2.50 against $0.25 is ten times too: no $1 floor under the checked token', () => {
  const m = market({ liquidityUsd: 0.25 })
  const hits = [{ address: 'OTHER', coingeckoId: null, liquidityUsd: 2.5, name: 'Abc', symbol: 'ABC' }]
  assert.equal(lookalike(m, hits).tone, 'bad')
})

test('14: liquidity under the thin line is never rounded up to it', () => {
  assert.equal(liquidityText(49_996), '$49,996')
  assert.equal(liquidityText(50_000), '$50.0K')
})
