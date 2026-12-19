// Adversary round 5 (token checker). Real saved CoinGecko answers (jup-token.json, jup-info.json), changed only where
// the test says so. Run: cd app && node --test src/features/token/data/adversary-r5-liquidity-contradiction.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket, verdict } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')
const good = { detail: 'x', title: 'No bigger token with this name', tone: 'good' } as const

// "Missing or contradictory data is 'not reported'". All pools together cannot hold less than one pool: the answer's
// total says $40, its biggest pool says $1.35M. The screen prints both ("Liquidity, all pools $40.00" and
// "$1.35M in the pool") and the check calls it a warning built on the impossible total.
test('a total liquidity smaller than one of its own pools is not reported, not a "Thin liquidity" warning', () => {
  const token = load('jup-token.json')
  token.data.attributes.total_reserve_in_usd = '40'
  const m = parseMarket(token, JUP)
  assert.ok(
    m.pools.some((p) => (p.reserveUsd ?? 0) > 1_000_000),
    'control: the biggest pool still says $1.35M',
  )
  const info = load('jup-info.json')
  info.data.attributes.is_honeypot = 'no'
  info.data.attributes.holders.distribution_percentage.top_10 = '20'
  // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
  info.data.attributes.holders.distribution_percentage.rest = String(
    100 -
      Number(info.data.attributes.holders.distribution_percentage.top_10) -
      Number(info.data.attributes.holders.distribution_percentage['11_20']) -
      Number(info.data.attributes.holders.distribution_percentage['21_40']),
  )
  const cs = checks(m, parseInfo(info, JUP), NOW, good)
  const row = cs.find((c) => /liquidity/i.test(c.title))!
  assert.equal(row.tone, 'unknown', `${row.title}: ${row.detail}`)
  assert.notEqual(verdict(cs).tone, 'bad', 'a warning sign was counted from an impossible total')
})
