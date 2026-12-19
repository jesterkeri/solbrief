// Adversary round 34 (token checker). Spec: "When the token answer leaves out one of its top pools, the biggest pool
// is not known: no 24 h move and no history", and "never a ... wrongly labelled number". parseMarket sorts the pools
// by reserve_in_usd and calls pools[0] the biggest, with a pool that has no reported reserve sorted LAST. When the
// biggest pool of the answer has no reserve (a new pool, or one CoinGecko has not priced), the second one is called
// "its biggest pool": its 24 h move is printed beside the price as the token's, the buyers-and-sellers check reads
// it, and the price history is fetched for it. That is the same "biggest pool is not known" case as a pool that is
// left out, and it is not marked.
// Real saved answer jup-token.json (2026-12-18), changed only where noted: the biggest pool (C8Gr..., $1.35M, +0.26%)
// has no reserve_in_usd; the pool that is then first by reserve (C1Mg..., -0.2%) is a $397K pool.
// Run: cd app && node --test src/features/token/data/adversary-r34-biggest-pool-unknown.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { parseMarket } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const BIGGEST = 'C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg'

function withUnpricedBiggest() {
  const body = load('jup-token.json')
  const big = body.included.find((p: any) => p.type === 'pool' && p.attributes.address === BIGGEST)
  assert.ok(Number(big.attributes.reserve_in_usd) > 1e6, 'control: it is the biggest pool of the real answer')
  delete big.attributes.reserve_in_usd
  return body
}

test("the biggest pool has no reserve: another pool's 24 h move is not the token's 24 h change", () => {
  const m = parseMarket(withUnpricedBiggest(), JUP)
  assert.ok(
    m.change24h === null || m.change24h === 0.26,
    `shown beside the price as the token's 24 h change: ${m.change24h} (the -0.2 is a $397K pool's)`,
  )
})

test('the biggest pool has no reserve: no smaller pool is the one whose buyers and sellers are read or charted', () => {
  const m = parseMarket(withUnpricedBiggest(), JUP)
  const first = m.pools[0]!
  assert.ok(
    m.poolsMissing === true || first.address === BIGGEST,
    `"its biggest pool" is ${first.address} (reserve ${first.reserveUsd}), not ${BIGGEST}`,
  )
})

// The same hole for a top pool the answer names and lists but does not describe: with no base_token and quote_token
// it cannot be shown to hold this token on one side, so it is dropped from `pools`, yet `poolsMissing` only looks at
// pools that are absent from `included`, so the next pool is "the biggest" again.
test('the biggest pool is listed without its base and quote tokens: the biggest pool is not known either', () => {
  const body = load('jup-token.json')
  const big = body.included.find((p: any) => p.type === 'pool' && p.attributes.address === BIGGEST)
  delete big.relationships
  const m = parseMarket(body, JUP)
  assert.ok(!m.pools.some((p) => p.address === BIGGEST), 'control: the undescribed pool is not in the list')
  assert.equal(m.poolsMissing, true, `pools[0] is ${m.pools[0]!.address}, shown as the biggest`)
  assert.equal(m.change24h, null)
})
