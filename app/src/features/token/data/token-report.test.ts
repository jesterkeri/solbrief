import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  checks,
  verdict,
  parseInfo,
  parseMarket,
  parseSearch,
  RULES,
  type TokenInfo,
  type TokenMarket,
  usd,
} from './token-report.ts'

// Real answers, saved from CoinGecko's public onchain API (api.geckoterminal.com/api/v2, the same schema as the paid
// /onchain routes our backend calls) on 2026-12-18 for JUP and a "bonk" search. Never shipped in the app.
const load = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')

test('a real search answer gives each base token once, most liquid first', () => {
  const hits = parseSearch(load('bonk-search.json'))
  assert.ok(hits.length >= 1)
  assert.equal(new Set(hits.map((h) => h.address)).size, hits.length)
  const bonk = hits.find((h) => h.address === 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')
  assert.ok(bonk)
  assert.equal(bonk.symbol, 'Bonk')
  for (let i = 1; i < hits.length; i++) assert.ok((hits[i - 1]!.liquidityUsd ?? -1) >= (hits[i]!.liquidityUsd ?? -1))
})

test('a search answer in the wrong shape is an error, not an empty list', () => {
  for (const bad of [null, [], {}, { data: {} }, 'x']) assert.throws(() => parseSearch(bad), /expected shape/)
  assert.deepEqual(parseSearch({ data: [] }), [])
})

// Codex token r1, 4 overruled skipping such a pool: an answer that does not describe its pools' tokens is incomplete,
// an error, never an empty "no tokens found".
test("a search answer missing a pool's base token is an error, not an empty list", () => {
  const body = {
    data: [{ attributes: { reserve_in_usd: '5' }, relationships: { base_token: { data: { id: 'solana_X' } } } }],
    included: [],
  }
  assert.throws(() => parseSearch(body), /expected shape/)
})

test('a real token answer: price, liquidity, pools sorted by reserve, the move only from pools where it is the base', () => {
  const m = parseMarket(load('jup-token.json'), JUP)
  assert.equal(m.symbol, 'JUP')
  assert.ok(m.priceUsd !== null && m.priceUsd > 0)
  assert.ok(m.liquidityUsd !== null && m.liquidityUsd > 0)
  assert.ok(m.pools.length >= 1)
  for (let i = 1; i < m.pools.length; i++)
    assert.ok((m.pools[i - 1]!.reserveUsd ?? -1) >= (m.pools[i]!.reserveUsd ?? -1))
  assert.ok(m.pools.every((p) => p.createdAt === null || !Number.isNaN(Date.parse(p.createdAt))))
})

test('a token answer for another address, or in the wrong shape, is an error', () => {
  assert.throws(
    () => parseMarket(load('jup-token.json'), 'So11111111111111111111111111111111111111112'),
    /expected shape/,
  )
  for (const bad of [null, {}, { data: null }, { data: { attributes: {} } }])
    assert.throws(() => parseMarket(bad, JUP), /expected shape/)
})

// The hand-made answers below name their pool among the token's top pools, as real answers do (Codex token r1, 1).
const TOP_P = { top_pools: { data: [{ id: 'solana_P', type: 'pool' }] } }

test('a quote-side pool never lends its price move to this token', () => {
  const body = {
    data: { attributes: { address: 'A', symbol: 'A', price_usd: '1' }, relationships: TOP_P },
    included: [
      {
        id: 'solana_P',
        type: 'pool',
        attributes: { address: 'P', reserve_in_usd: '9', price_change_percentage: { h24: '50' } },
        relationships: {
          base_token: { data: { id: 'solana_OTHER' } },
          quote_token: { data: { id: 'solana_A' } },
        },
      },
    ],
  }
  const m = parseMarket(body, 'A')
  assert.equal(m.change24h, null)
  assert.equal(m.pools[0]!.change24h, null)
})

test('impossible numbers are not reported', () => {
  const body = {
    data: {
      attributes: { address: 'A', symbol: 'A', price_usd: '0', total_reserve_in_usd: 'abc' },
      relationships: TOP_P,
    },
    included: [
      {
        id: 'solana_P',
        type: 'pool',
        attributes: {
          address: 'P',
          price_change_percentage: { h24: '-150' },
          transactions: { h24: { buyers: -1, sellers: 2.5 } },
        },
        relationships: { base_token: { data: { id: 'solana_A' } } },
      },
    ],
  }
  const m = parseMarket(body, 'A')
  assert.equal(m.priceUsd, null)
  assert.equal(m.liquidityUsd, null)
  assert.equal(m.change24h, null)
  assert.equal(m.pools[0]!.buyers24h, null)
  assert.equal(m.pools[0]!.sellers24h, null)
})

test('real token info: authorities, holders, score', () => {
  const i = parseInfo(load('jup-info.json'), JUP)
  assert.equal(i.mintAuthority, 'no')
  assert.equal(i.freezeAuthority, 'no')
  assert.ok(i.holders && i.holders.count !== null && i.holders.count > 0)
  assert.ok(i.holders.top10Pct !== null && i.holders.top10Pct > 0 && i.holders.top10Pct <= 100)
  assert.ok(i.gtScore !== null)
  assert.equal(i.bondingCurve, false)
})

test('token info for another address is an error; unknown values are null, not guessed', () => {
  assert.throws(() => parseInfo(load('jup-info.json'), 'B'), /expected shape/)
  const i = parseInfo(
    {
      data: {
        attributes: {
          address: 'A',
          mint_authority: 'maybe',
          is_honeypot: 'unknown',
          gt_score: 140,
          launchpad_details: {},
        },
      },
    },
    'A',
  )
  assert.equal(i.mintAuthority, null)
  assert.equal(i.honeypot, null)
  assert.equal(i.gtScore, null)
  assert.equal(i.holders, null)
  assert.equal(i.bondingCurve, null)
})

const market = (over: Partial<TokenMarket> = {}): TokenMarket => ({
  address: 'A',
  change24h: null,
  coingeckoId: null,
  fdvUsd: null,
  liquidityUsd: 1_000_000,
  marketCapUsd: null,
  name: 'A',
  priceUsd: 1,
  symbol: 'A',
  volume24h: null,
  pools: [
    {
      address: 'P',
      buyers24h: 100,
      change24h: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      name: 'A / SOL',
      reserveUsd: 1,
      sellers24h: 90,
      traders24h: null,
      volume24h: 1,
    },
  ],
  ...over,
})
const info = (over: Partial<TokenInfo> = {}): TokenInfo => ({
  bondingCurve: false,
  graduated: false,
  coingeckoId: null,
  freezeAuthority: 'no',
  gtScore: 80,
  gtVerified: true,
  honeypot: 'no',
  mintAuthority: 'no',
  holders: { count: 1000, top10Pct: 20, updatedAt: null },
  ...over,
})
const bad = (cs: ReturnType<typeof checks>) => cs.filter((c) => c.tone === 'bad').map((c) => c.title)

test('a healthy token shows no warning sign', () => {
  assert.deepEqual(bad(checks(market(), info(), NOW)), [])
})

test('each warning sign fires on its own', () => {
  assert.deepEqual(bad(checks(market(), info({ mintAuthority: 'yes' }), NOW)), ['More can be minted'])
  assert.deepEqual(bad(checks(market(), info({ freezeAuthority: 'yes' }), NOW)), ['Tokens can be frozen'])
  assert.deepEqual(bad(checks(market(), info({ honeypot: 'yes' }), NOW)), ['Flagged as a honeypot'])
  assert.deepEqual(
    bad(checks(market(), info({ holders: { count: 5000, top10Pct: RULES.concentratedPct, updatedAt: null } }), NOW)),
    ['A few wallets hold most of it'],
  )
  assert.deepEqual(bad(checks(market(), info({ bondingCurve: true }), NOW)), ['Still on a launchpad'])
  assert.deepEqual(bad(checks(market({ liquidityUsd: RULES.thinLiquidityUsd - 1 }), info(), NOW)), ['Thin liquidity'])
  const young = market({ pools: [{ ...market().pools[0]!, createdAt: new Date(NOW - 2 * 86_400_000).toISOString() }] })
  assert.deepEqual(bad(checks(young, info(), NOW)), ['Very new'])
  const selling = market({ pools: [{ ...market().pools[0]!, buyers24h: 20, sellers24h: 30 }] })
  assert.deepEqual(bad(checks(selling, info(), NOW)), ['More sellers than buyers'])
})

test('a handful of traders is too few to read, not pressure and not calm', () => {
  const few = market({ pools: [{ ...market().pools[0]!, buyers24h: 1, sellers24h: 10 }] })
  assert.deepEqual(bad(checks(few, info(), NOW)), [])
  assert.equal(checks(few, info(), NOW).find((c) => /sellers/.test(c.title))?.tone, 'unknown')
  // Different wallets count, not buyers plus sellers (Codex token r1, 10): 1 buyer and 19 sellers may be only 19
  // wallets, too few; CoinGecko's count of 20 different wallets is enough.
  const pool = { ...market().pools[0]!, buyers24h: 1, sellers24h: RULES.minTraders - 1 }
  assert.deepEqual(bad(checks(market({ pools: [pool] }), info(), NOW)), [])
  const many = market({ pools: [{ ...pool, traders24h: RULES.minTraders }] })
  assert.deepEqual(bad(checks(many, info(), NOW)), ['More sellers than buyers'])
})

test('missing data says "not reported", never a good sign', () => {
  const cs = checks(
    market({ liquidityUsd: null, pools: [] }),
    info({ mintAuthority: null, freezeAuthority: null, honeypot: null, holders: null }),
    NOW,
  )
  assert.deepEqual(bad(cs), [])
  assert.equal(cs.filter((c) => c.tone === 'good').length, 0)
  assert.ok(cs.filter((c) => c.tone === 'unknown').length >= 5)
})

test('without token info its four checks are listed as not reported, never left out', () => {
  const cs = checks(market(), null, NOW)
  assert.deepEqual(
    cs.filter((c) => c.tone === 'unknown').map((c) => c.title),
    ['Mint authority', 'Freeze authority', 'Honeypot check', 'Holder concentration'],
  )
  assert.equal(verdict(cs).title, 'Not enough data')
})

test('a pool dated in the future does not count for age', () => {
  const future = market({ pools: [{ ...market().pools[0]!, createdAt: new Date(NOW + 86_400_000).toISOString() }] })
  assert.equal(checks(future, info(), NOW).find((c) => c.title === 'Pool age')?.tone, 'unknown')
})

test('dollar amounts read short', () => {
  assert.equal(usd(2_954_548), '$2.95M')
  assert.equal(usd(1_369_612_353), '$1.37B')
  assert.equal(usd(49_999), '$50.0K')
  assert.equal(usd(5.5), '$5.50')
})

test('the verdict counts warning signs, and never calls missing data clear', () => {
  assert.deepEqual(verdict(checks(market(), info(), NOW)).tone, 'clear')
  assert.equal(verdict(checks(market(), info({ mintAuthority: 'yes' }), NOW)).title, '1 warning sign')
  assert.equal(
    verdict(checks(market({ liquidityUsd: 1 }), info({ mintAuthority: 'yes' }), NOW)).title,
    '2 warning signs',
  )
  assert.equal(verdict(checks(market(), info({ mintAuthority: null, freezeAuthority: null }), NOW)).tone, 'unknown')
  // Market only, info missing: the safety checks are unknown, so never clear.
  assert.equal(verdict(checks(market(), null, NOW)).tone, 'unknown')
  // One check missing is said by name.
  const one = verdict(checks(market(), info({ honeypot: null }), NOW))
  assert.deepEqual([one.tone, one.title], ['unknown', 'No warning signs, 1 check not reported'])
  assert.match(one.detail, /Honeypot check/)
  assert.equal(verdict(checks(market({ liquidityUsd: null, pools: [] }), null, NOW)).tone, 'unknown')
  assert.ok(!/safe\b/.test(verdict(checks(market(), info(), NOW)).title))
})
