// Adversary round 23 (token checker). Spec: "Missing or contradictory data is 'not reported' and never counts as a
// pass" and "buyers and sellers in 24 h". Round 13 refuses buyers above buys and sellers above sells (each buyer
// bought at least once). CoinGecko's same h24 block also gives unique_traders: the wallets that traded at all. Every
// buyer and every seller is one of them, so it cannot be under the larger of the two counts, and cannot be over
// buyers + sellers (a wallet is counted once). The saved JUP pool says 137 buyers, 119 sellers, 195 unique traders.
// With unique_traders changed to 10 the pool says 137 buyers traded among 10 wallets, and checks() still prints
// "No rush to sell: 137 buyers, 119 sellers" as a passed check.
// Real saved answers (jup-token.json, jup-info.json, 18 Dec 2026); only the top pool's unique_traders is changed.
// Run: cd app && node --test src/features/token/data/adversary-r23-unique-traders-contradiction.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-19T00:00:00Z')

test('137 buyers and 119 sellers among 10 unique traders is not a passed "No rush to sell" check', () => {
  const token = load('jup-token.json')
  const pool = token.included.find(
    (p: any) => p.type === 'pool' && p.attributes.address === token.data.relationships.top_pools.data[0].id.slice(7),
  )
  const h24 = pool.attributes.transactions.h24
  assert.deepEqual([h24.buyers, h24.sellers, h24.unique_traders], [137, 119, 195], 'control: the real counts')
  h24.unique_traders = 10
  const cs = checks(parseMarket(token, JUP), parseInfo(load('jup-info.json'), JUP), NOW)
  const row = cs.find((c) => /buyers|sellers|rush/i.test(c.title))!
  assert.equal(row.tone, 'unknown', `${row.title}: ${row.detail}`)
})
