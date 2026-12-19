// Adversary round 15 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number".
// Real saved answers (jup-token.json, jup-info.json, 2026-12-18), changed only where each test says so.
// Run: cd app && node --test src/features/token/data/adversary-r15-rounded-claims.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, lookalike, parseInfo, parseMarket, type TokenHit } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')

test('with 824,109 holders, a top-10 share of 99.96% is not printed as "100.0%" (all of the supply)', () => {
  const body = load('jup-info.json')
  // 99.96 + 0.02 + 0.01 + 0.01 = 100: the buckets fit together, so the share is reported.
  body.data.attributes.holders.distribution_percentage = {
    top_10: '99.96',
    '11_20': '0.02',
    '21_40': '0.01',
    rest: '0.01',
  }
  const cs = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(body, JUP), NOW)
  const row = cs.find((c) => /wallets hold|spread/i.test(c.title))!
  assert.ok(row, 'the concentration row exists')
  assert.ok(!/\b100\.0%/.test(row.detail), `"${row.title}" (${row.tone}): ${row.detail}`)
})

test('"has at least $X" is never above what the token has: 12,360 is not "at least $12.4K"', () => {
  const m = {
    ...parseMarket(load('jup-token.json'), JUP),
    coingeckoId: null,
    liquidityUsd: 1_000,
    name: 'Zed',
    symbol: 'ZED',
  }
  const big: TokenHit = {
    address: 'So11111111111111111111111111111111111111112',
    coingeckoId: null,
    liquidityUsd: 12_360,
    name: 'Zed',
    symbol: 'ZED',
  }
  const c = lookalike(m, [big])
  assert.equal(c.tone, 'bad')
  // "at least $12.4K" would claim 12,400 or more; the token has 12,360.
  assert.ok(!/at least \$12\.4K/.test(c.detail), c.detail)
})
