import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, lookalike, parseInfo, parseMarket, parseSearch } from './token-report.ts'

// Adversary round 9. Real saved answers (jup-token.json, jup-info.json, bonk-search.json, 2026-12-18), changed only
// where each test says so.
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')

test('a top-10 share that prints as 50.0% is not filed under "Holdings are spread out"', () => {
  // 49.96 prints as "50.0%", and 50.0 is the line where the report says "A few wallets hold most of it".
  const body = load('jup-info.json')
  body.data.attributes.holders.distribution_percentage.top_10 = '49.96'
  // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
  body.data.attributes.holders.distribution_percentage.rest = String(
    100 -
      Number(body.data.attributes.holders.distribution_percentage.top_10) -
      Number(body.data.attributes.holders.distribution_percentage['11_20']) -
      Number(body.data.attributes.holders.distribution_percentage['21_40']),
  )
  const row = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(body, JUP), NOW).find((c) =>
    /wallets hold|spread/i.test(c.title),
  )!
  assert.ok(!(row.tone === 'good' && /\b50\.0%/.test(row.detail)), `"${row.title}" (${row.tone}): ${row.detail}`)
})

test('a copy of Bonk with $50K is flagged: the real Bonk holds far more than 10x that across its pools', () => {
  const hits = parseSearch(load('bonk-search.json'))
  const real = hits.find((h) => h.address === 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')!
  const m = parseMarket(load('jup-token.json'), JUP)
  // This one shares Bonk's symbol and name, has no CoinGecko coin id, and $50,000 in all its pools together.
  const copy = { ...m, coingeckoId: null, liquidityUsd: 50_000, name: 'Bonk', symbol: 'Bonk' }
  // The 16 Bonk pools in this one answer alone hold $657K, 13x as much (the biggest single pool is $204K, 4x).
  assert.ok(real.liquidityUsd !== null)
  const c = lookalike(copy, hits)
  assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
})
