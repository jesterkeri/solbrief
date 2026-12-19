// Adversary round 16 (token checker). Spec: "Real data or a clear error; never a made-up, rounded-away, impossible or
// wrongly labelled number." The "24 h change" printed beside the price is the price move of one pool. When the biggest
// pool does not report a move (a new pool, or one where this token is the quote token, whose move is the other token's),
// parseMarket takes the first pool further down that does, however small: a $57 pool that moved +4200% becomes "the
// token's 24 h change" beside a price that did not move.
// Real saved answer jup-token.json (2026-12-18), changed only where noted: the two biggest pools report no 24 h move,
// and the third pool (really $57,003) holds $57.14 and reports +4200%.
// Run: cd app && node --test src/features/token/data/adversary-r16-change-other-pool.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { parseMarket } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

test("a 24 h move reported only by a $57 pool is not the token's 24 h change when its biggest pools report none", () => {
  const token = load('jup-token.json')
  const pools = token.included
    .filter((p: any) => p.type === 'pool')
    .sort((a: any, b: any) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd))
  assert.equal(pools.length, 3, 'control: the real answer lists three pools')
  const [big, mid, dust] = pools
  assert.ok(Number(big.attributes.reserve_in_usd) > 1e6 && Number(mid.attributes.reserve_in_usd) > 3e5)
  big.attributes.price_change_percentage.h24 = null
  mid.attributes.price_change_percentage.h24 = null
  dust.attributes.reserve_in_usd = '57.14'
  dust.attributes.price_change_percentage.h24 = '4200'
  const m = parseMarket(token, JUP)
  assert.equal(m.change24h, null, `shown as the token's 24 h change: ${m.change24h}`)
})
