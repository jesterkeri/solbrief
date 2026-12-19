import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket, verdict, type TokenMarket } from './token-report.ts'

// Real JUP answers (see token-report.test.ts), changed only where each test says so.
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')
const market = () => parseMarket(load('jup-token.json'), JUP)

test('control: real JUP with a spread-out top 10 and every authority off has no warning', () => {
  const body = load('jup-info.json')
  body.data.attributes.holders.distribution_percentage.top_10 = '20'
  // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
  body.data.attributes.holders.distribution_percentage.rest = String(
    100 -
      Number(body.data.attributes.holders.distribution_percentage.top_10) -
      Number(body.data.attributes.holders.distribution_percentage['11_20']) -
      Number(body.data.attributes.holders.distribution_percentage['21_40']),
  )
  body.data.attributes.is_honeypot = 'no'
  const v = verdict(checks(market(), parseInfo(body, JUP), NOW))
  assert.equal(v.tone, 'clear')
})

test('no safety details at all (the info call failed or is still loading) is never a "No warning signs" verdict', () => {
  const v = verdict(checks(market(), null, NOW))
  assert.notEqual(v.tone, 'clear', `got "${v.title}" with mint, freeze, honeypot and holders all unchecked`)
})

test('CoinGecko saying honeypot "unknown" (as it does for the real JUP answer) is shown as not reported, not dropped', () => {
  const body = load('jup-info.json')
  body.data.attributes.holders.distribution_percentage.top_10 = '20'
  // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
  body.data.attributes.holders.distribution_percentage.rest = String(
    100 -
      Number(body.data.attributes.holders.distribution_percentage.top_10) -
      Number(body.data.attributes.holders.distribution_percentage['11_20']) -
      Number(body.data.attributes.holders.distribution_percentage['21_40']),
  )
  assert.equal(body.data.attributes.is_honeypot, 'unknown')
  const cs = checks(market(), parseInfo(body, JUP), NOW)
  assert.ok(
    cs.some((c) => /honeypot/i.test(c.title) && c.tone === 'unknown'),
    'no honeypot row marked not reported',
  )
  assert.notEqual(verdict(cs).tone, 'clear')
})

test('a pool with 0 buyers and 19 sellers is not "No rush to sell"', () => {
  const m: TokenMarket = market()
  m.pools[0]!.buyers24h = 0
  m.pools[0]!.sellers24h = 19
  const c = checks(m, null, NOW).find((x) => /sell/i.test(x.title))!
  assert.notEqual(c.tone, 'good', `${c.title}: ${c.detail}`)
})
