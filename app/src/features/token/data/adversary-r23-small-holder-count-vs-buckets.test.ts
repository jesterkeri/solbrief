// Adversary round 23 (token checker). Spec: "Missing or contradictory data is 'not reported' and never counts as a
// pass" and "'No warning signs found' only when every check is known and clean". The safety details give a holder
// count and how the supply splits over the top 10 wallets, wallets 11-20, wallets 21-40 and "rest" (every wallet past
// the 40th). A token with 25 holders has no wallet past the 40th, so "rest" must be 0. checks() reads only one thing
// from the count (the top-10 share cannot be under 1000 / count), so 25 holders beside "rest: 20%" is passed as
// "Holdings are spread out" and, with every other check clean, the verdict is "No warning signs found".
// Real saved answers (jup-token.json, jup-info.json, 18 Dec 2026); only the holders block of the details is changed
// (honeypot set to "no" so only the holders block decides the verdict).
// Run: cd app && node --test src/features/token/data/adversary-r23-small-holder-count-vs-buckets.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket, verdict } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-19T00:00:00Z')

test('25 holders beside 20% held past the 40th wallet is not a passed concentration check', () => {
  const raw = load('jup-info.json')
  raw.data.attributes.is_honeypot = 'no'
  raw.data.attributes.holders = {
    count: 25,
    distribution_percentage: { top_10: '45', '11_20': '25', '21_40': '10', rest: '20' },
    last_updated: '2026-12-18T21:29:50Z',
  }
  const info = parseInfo(raw, JUP)
  assert.equal(info.holders?.count, 25)
  assert.equal(info.holders?.top10Pct, 45)
  const cs = checks(parseMarket(load('jup-token.json'), JUP), info, NOW)
  const row = cs.find((c) => /wallets|concentration|spread/i.test(c.title))!
  assert.notEqual(row.tone, 'good', `${row.title}: ${row.detail}`)
  assert.notEqual(
    verdict(cs).title,
    'No warning signs found',
    'the verdict counts a 25-holder token with 20% past the 40th wallet as a pass',
  )
})
