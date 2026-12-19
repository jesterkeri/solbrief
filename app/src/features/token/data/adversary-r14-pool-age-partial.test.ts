// Adversary round 14 (token checker). Spec: "Missing or contradictory data is 'not reported'", and the pool-age rule
// (RULES.youngDays): "the oldest pool in the token's top pools is younger than this". Real saved JUP answer
// (jup-token.json, 2026-12-18), changed only where the test says so: its biggest pool (1.35M of the 1.8M listed) has no
// pool_created_at (CoinGecko sends null for some pools), and the two small pools are 5 and 3 days old. The oldest
// pool is then unknown, yet the screen says "Very new: Its oldest pool opened 5 days ago" (a warning sign) for a
// token whose biggest pool may be years old.
// Run: cd app && node --test src/features/token/data/adversary-r14-pool-age-partial.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket, verdict } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')
const DAY = 86_400_000

test('a biggest pool with no creation date is not read as "Very new" from the small pools that have one', () => {
  const token = load('jup-token.json')
  const pools = token.included.filter((p: any) => p.type === 'pool')
  pools.sort((a: any, b: any) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd))
  pools[0].attributes.pool_created_at = null
  pools[1].attributes.pool_created_at = new Date(NOW - 5 * DAY).toISOString()
  pools[2].attributes.pool_created_at = new Date(NOW - 3 * DAY).toISOString()
  const info = load('jup-info.json')
  info.data.attributes.is_honeypot = 'no'
  info.data.attributes.holders.distribution_percentage = { top_10: '20', '11_20': '10', '21_40': '10', rest: '60' }
  const cs = checks(parseMarket(token, JUP), parseInfo(info, JUP), NOW)
  const age = cs.find((c) => /history|very new|pool age/i.test(c.title))!
  assert.notEqual(age.tone, 'bad', `${age.title}: ${age.detail}`)
  assert.notEqual(verdict(cs).tone, 'bad', `the verdict is "${verdict(cs).title}" because of an age that is not known`)
})
