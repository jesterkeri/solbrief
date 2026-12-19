// Adversary round 13 (token checker). Spec: "Missing or contradictory data is 'not reported' and never counts as a pass."
// Real saved CoinGecko answers (jup-token.json, jup-info.json, 2026-12-18), changed only where each test says so.
// Run: cd app && node --test src/features/token/data/adversary-r13-contradictions.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket, verdict } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')

function cleanInfo(): any {
  const body = load('jup-info.json')
  body.data.attributes.is_honeypot = 'no'
  // A consistent, spread-out split (it adds up to 100 and each bucket is no bigger than the one before it).
  body.data.attributes.holders.distribution_percentage = { top_10: '20', '11_20': '10', '21_40': '10', rest: '60' }
  return body
}

test('control: the real answers with a consistent spread-out split give "No warning signs found"', () => {
  const cs = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(cleanInfo(), JUP), NOW)
  assert.equal(verdict(cs).title, 'No warning signs found')
})

test('a top pool with 500 buyers but only 10 buys (a buyer buys at least once) is not "No rush to sell"', () => {
  const token = load('jup-token.json')
  const pool = token.included.find(
    (p: any) => p.type === 'pool' && p.attributes.address === token.data.relationships.top_pools.data[0].id.slice(7),
  )
  const h24 = pool.attributes.transactions.h24
  assert.ok(h24.buys >= h24.buyers && h24.sells >= h24.sellers, 'control: the real pool has buys >= buyers')
  h24.buys = 10
  h24.buyers = 500
  h24.sells = 530
  h24.sellers = 100
  const cs = checks(parseMarket(token, JUP), parseInfo(cleanInfo(), JUP), NOW)
  const row = cs.find((c) => /buyers|sellers|rush/i.test(c.title))!
  assert.equal(row.tone, 'unknown', `${row.title}: ${row.detail}`)
  assert.notEqual(
    verdict(cs).title,
    'No warning signs found',
    'the verdict counts the impossible trading counts as a pass',
  )
})

test('top 10 holding 5% while the next ten hold 60% (each of them holds less than any of the top 10) is not "spread out"', () => {
  const body = cleanInfo()
  body.data.attributes.holders.distribution_percentage = { top_10: '5', '11_20': '60', '21_40': '5', rest: '30' }
  const cs = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(body, JUP), NOW)
  const row = cs.find((c) => /concentration|wallets hold|spread/i.test(c.title))!
  assert.notEqual(row.tone, 'good', `${row.title}: ${row.detail}`)
  assert.notEqual(verdict(cs).title, 'No warning signs found', 'the verdict counts the impossible split as a pass')
})

test('buckets that add up to 35% of the supply are not a passed concentration check', () => {
  const body = cleanInfo()
  body.data.attributes.holders.distribution_percentage = { top_10: '5', '11_20': '3', '21_40': '2', rest: '25' }
  const cs = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(body, JUP), NOW)
  const row = cs.find((c) => /concentration|wallets hold|spread/i.test(c.title))!
  assert.notEqual(row.tone, 'good', `${row.title}: ${row.detail}`)
  assert.notEqual(verdict(cs).title, 'No warning signs found', 'the verdict counts the impossible split as a pass')
})
