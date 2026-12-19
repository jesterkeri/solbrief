// Adversary round 2 (token checker). Real saved CoinGecko answers (jup-info.json, jup-chart.json), changed only where
// each test says so. Each test fails against the code as of 7b6bb4d.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { chartStats, checks, parseChart, parseInfo, parseMarket, verdict } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')
const market = () => parseMarket(load('jup-token.json'), JUP)

// Everything off or clean in the real JUP safety answer, so only the holders block decides the verdict.
function cleanInfo(): any {
  const body = load('jup-info.json')
  body.data.attributes.is_honeypot = 'no'
  return body
}

test('a holders block with 0 holders and 0% in the top 10 (nothing indexed) is not a passed concentration check', () => {
  const body = cleanInfo()
  body.data.attributes.holders = {
    count: 0,
    distribution_percentage: { top_10: '0.0', '11_20': '0.0', '21_40': '0.0', rest: '0.0' },
    last_updated: '2026-12-18T21:29:50Z',
  }
  const cs = checks(market(), parseInfo(body, JUP), NOW)
  const row = cs.find((c) => /wallets|concentration/i.test(c.title + c.detail))!
  assert.notEqual(row.tone, 'good', `${row.title}: ${row.detail}`)
  assert.notEqual(verdict(cs).tone, 'clear', 'verdict says "No warning signs found" on a token with no holder data')
})

test('3 holders cannot have their top 10 hold 30%: the contradiction is not shown as "spread out"', () => {
  const body = cleanInfo()
  body.data.attributes.holders.count = 3
  body.data.attributes.holders.distribution_percentage.top_10 = '30'
  // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
  body.data.attributes.holders.distribution_percentage.rest = String(
    100 -
      Number(body.data.attributes.holders.distribution_percentage.top_10) -
      Number(body.data.attributes.holders.distribution_percentage['11_20']) -
      Number(body.data.attributes.holders.distribution_percentage['21_40']),
  )
  const cs = checks(market(), parseInfo(body, JUP), NOW)
  const row = cs.find((c) => /wallets|concentration/i.test(c.title + c.detail))!
  assert.notEqual(row.tone, 'good', `${row.title}: ${row.detail}`)
})

test('one dropped candle in the last day does not stretch "the last 24 hours" over 28 hours', () => {
  const body = load('jup-chart.json')
  const list = body.data.attributes.ohlcv_list // newest first
  list[2] = [list[2][0], 1, 0.5, 1, 1, 5] // impossible (high under open): dropped by parseChart
  const cs = parseChart(body, JUP)
  assert.equal(cs.length, 41)
  const last = cs[cs.length - 1]!.t
  const inLastDay = cs.filter((c) => c.t > last - 24 * 3_600_000).reduce((s, c) => s + c.volume, 0)
  const s = chartStats(cs)!
  assert.ok(inLastDay > 0)
  // Codex token r1, 6 overruled the old answer (the sum of the 5 candles left): a day with a candle missing is not
  // "the last 24 h", so its volume is not reported, and never stretched over 28 hours either.
  assert.equal(s.volume24h, null, 'the "24 h" volume is read from a day with a candle missing')
})
