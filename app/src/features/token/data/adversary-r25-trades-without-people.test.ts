// Adversary round 25 (token checker). Spec: "Missing or contradictory data is 'not reported' and never counts as a
// pass" and "buyers and sellers in 24 h". Round 13 refuses more buyers than buys, and round 23 fewer unique traders than
// buyers. The same h24 block has three more impossible shapes that are still printed as a result:
//   - sells above 0 but sellers 0 (every sell has a seller): printed as a passed "No rush to sell: N buyers, 0 sellers";
//   - buys above 0 but buyers 0: printed as a "More sellers than buyers" warning built on a count that cannot be right;
//   - unique_traders above buyers + sellers (a wallet is counted once, and each trader is a buyer or a seller or both).
// Real saved answers (jup-token.json, jup-info.json, 18 Dec 2026); the saved JUP top pool says 547 buys, 530 sells,
// 137 buyers, 119 sellers, 195 unique traders. Every saved pool in fixtures/ keeps all three rules (checked by hand
// over every window of every saved pool). Only the one field named in each test is changed.
// Run: cd app && node --test src/features/token/data/adversary-r25-trades-without-people.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-19T00:00:00Z')

function row(change: (h24: any) => void) {
  const token = load('jup-token.json')
  const pool = token.included.find(
    (p: any) => p.type === 'pool' && p.attributes.address === token.data.relationships.top_pools.data[0].id.slice(7),
  )
  const h24 = pool.attributes.transactions.h24
  assert.deepEqual(
    [h24.buys, h24.sells, h24.buyers, h24.sellers, h24.unique_traders],
    [547, 530, 137, 119, 195],
    'control: the real counts',
  )
  change(h24)
  const cs = checks(parseMarket(token, JUP), parseInfo(load('jup-info.json'), JUP), NOW)
  return cs.find((c) => /buyers|sellers|rush/i.test(c.title))!
}

test('530 sells by 0 sellers is not a passed "No rush to sell"', () => {
  const r = row((h) => {
    h.sellers = 0
  })
  assert.equal(r.tone, 'unknown', `${r.title}: ${r.detail}`)
})

test('547 buys by 0 buyers is not a warning built on a count of 0 buyers', () => {
  const r = row((h) => {
    h.buyers = 0
  })
  assert.equal(r.tone, 'unknown', `${r.title}: ${r.detail}`)
})

test('100,000 unique traders among 137 buyers and 119 sellers is not a passed check', () => {
  const r = row((h) => {
    h.unique_traders = 100_000
  })
  assert.equal(r.tone, 'unknown', `${r.title}: ${r.detail}`)
})
