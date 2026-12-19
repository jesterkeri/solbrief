// Adversary round 23 (token checker). Spec: "Missing or contradictory data is 'not reported' and never counts as a
// pass" and "never a made-up, rounded-away, impossible or wrongly labelled number". checks() reads a holder count of 10
// or fewer as "Only N wallets hold it" (a warning sign) "whatever share the answer gives for its top 10". But the same
// safety-details answer can say the top 10 wallets hold 20% and that wallets beyond the 40th hold another 60%: that
// answer has more than 10 wallets, so "Only 5 wallets hold it" is a made-up number taken from a contradiction, and the
// "all of it" claim is false by the answer's own shares. A contradiction must be "not reported", like the more-than-10
// case two lines above it (holderCount > 10 and a top-10 share under 1000 / count).
// Real saved answers (jup-token.json, jup-info.json, 18 Dec 2026); only the holders block of the details is changed.
// Run: cd app && node --test src/features/token/data/adversary-r23-few-holders-contradiction.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-19T00:00:00Z')

test('a count of 5 holders beside shares that put 60% in wallets past the 40th is not written as "Only 5 wallets hold it"', () => {
  const raw = load('jup-info.json')
  raw.data.attributes.holders = {
    count: 5,
    distribution_percentage: { top_10: '20', '11_20': '10', '21_40': '10', rest: '60' },
    last_updated: '2026-12-18T21:29:50Z',
  }
  const info = parseInfo(raw, JUP)
  assert.equal(info.holders?.count, 5)
  assert.equal(info.holders?.top10Pct, 20)
  const row = checks(parseMarket(load('jup-token.json'), JUP), info, NOW).find((c) =>
    /wallets|Holder|Holdings/.test(c.title),
  )!
  assert.notEqual(
    row.tone,
    'bad',
    `shown as a warning: "${row.title}: ${row.detail}" while the same answer puts 80% of the supply outside the top 10`,
  )
  assert.doesNotMatch(row.detail, /Only 5 wallets/)
})
