// Adversary round 4 (token checker). Real saved CoinGecko answers (jup-token.json, jup-info.json), changed only where
// each test says so. Run: cd app && node --test src/features/token/data/adversary-r4-impossible.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, lookalike, parseInfo, parseMarket, usd, verdict, type TokenHit } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')
const good = { detail: 'x', title: 'No bigger token with this name', tone: 'good' } as const

function info(count: number, top10: string): any {
  const body = load('jup-info.json')
  body.data.attributes.is_honeypot = 'no'
  body.data.attributes.holders.count = count
  body.data.attributes.holders.distribution_percentage.top_10 = top10
  // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
  body.data.attributes.holders.distribution_percentage.rest = String(
    100 -
      Number(body.data.attributes.holders.distribution_percentage.top_10) -
      Number(body.data.attributes.holders.distribution_percentage['11_20']) -
      Number(body.data.attributes.holders.distribution_percentage['21_40']),
  )
  return body
}

// With N holders, the 10 largest hold at least 10/N of the supply (each of them is at least the average). 15 holders
// whose top 10 hold 20% would mean the other 5 hold 80%, so each of them is bigger than every one of the top 10.
test('15 holders cannot have their top 10 hold 20%: the contradiction is not shown as "spread out"', () => {
  const cs = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(info(15, '20'), JUP), NOW, good)
  const row = cs.find((c) => /holder|wallet|holding/i.test(c.title))!
  assert.notEqual(row.tone, 'good', `${row.title}: ${row.detail}`)
  assert.notEqual(verdict(cs).tone, 'clear', 'an impossible holder split gives "No warning signs found"')
})

// 1,000 holders with a top 10 of 0.5%: the average holder would hold 0.1%, so the top 10 hold at least 1%.
test('1,000 holders whose top 10 hold 0.5% is not shown as "spread out"', () => {
  const cs = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(info(1000, '0.5'), JUP), NOW, good)
  const row = cs.find((c) => /holder|wallet|holding/i.test(c.title))!
  assert.notEqual(row.tone, 'good', `${row.title}: ${row.detail}`)
})

const market = (over: object = {}) => ({ ...parseMarket(load('jup-token.json'), JUP), coingeckoId: null, ...over })
const hit = (liquidityUsd: number | null): TokenHit => ({
  address: 'So11111111111111111111111111111111111111112',
  coingeckoId: 'jupiter-other',
  liquidityUsd,
  name: 'Jupiter',
  symbol: 'JUP',
})

// "10x its liquidity": this token's liquidity is the $2.95M in all its pools, and the report prints it. A namesake whose
// biggest pool is $4M has 1.4x that, not 10x, but the check compares it with this token's biggest pool alone.
test('a namesake with 1.4x this token’s liquidity is not 10x bigger, whatever one pool holds', () => {
  const m = market({
    liquidityUsd: 2_955_161,
    pools: market().pools.map((p: any, i: number) => (i === 0 ? { ...p, reserveUsd: 300_000 } : p)),
  })
  const c = lookalike(m, [hit(4_000_000)])
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
})

// No liquidity figure and no pools: nothing is known about how big this token is, so no other token is known to be 10x it.
test('a token with unknown liquidity is not called a copy of a namesake with $10 in a pool', () => {
  const c = lookalike(market({ liquidityUsd: null, pools: [] }), [hit(10)])
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
})

test('a dollar amount just under a unit change does not carry the wrong unit', () => {
  assert.doesNotMatch(usd(999_999), /1000\.0K/)
  assert.doesNotMatch(usd(999_999_999), /1000\.00M/)
})

test('a few cents of liquidity are not written as "$0"', () => {
  assert.notEqual(usd(0.4), '$0')
})

// A negative dollar amount (liquidity, volume, market cap, pool reserve) is as impossible as the negative holder value
// parseHolders already drops.
test('negative liquidity, volume, market cap or pool reserve is not reported', () => {
  const body = load('jup-token.json')
  body.data.attributes.total_reserve_in_usd = '-500'
  body.data.attributes.volume_usd.h24 = '-20'
  body.data.attributes.market_cap_usd = '-7'
  for (const p of body.included) if (p.type === 'pool') p.attributes.reserve_in_usd = '-3'
  const m = parseMarket(body, JUP)
  assert.equal(m.liquidityUsd, null, 'liquidity')
  assert.equal(m.volume24h, null, 'volume')
  assert.equal(m.marketCapUsd, null, 'market cap')
  assert.ok(
    m.pools.every((p) => p.reserveUsd === null),
    'pool reserve',
  )
})
