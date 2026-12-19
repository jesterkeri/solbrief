import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

// Adversary round 32. "Missing or contradictory data is 'not reported' and never counts as a pass." Round 10 made a
// same-name token whose pools ALL lack reserve_in_usd "unmeasured". A namesake with only SOME of its pools unreported
// is still summed as if those pools held nothing (parseSearch: `(seen.liquidityUsd ?? 0) + reserve`), so the sum is a
// number and lookalike() treats the namesake as measured. Real saved answers (jup-token.json, pengu-search.json,
// 2026-12-18), changed only where the test says so.
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const PENGU = '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv'

test('a namesake whose three biggest pools have no reported reserve is not a measured, smaller namesake', () => {
  const body = load('pengu-search.json')
  // Only the real PENGU stays in the answer, and CoinGecko did not report the reserve of its three biggest pools.
  body.data = body.data.filter((p: any) => p.relationships.base_token.data.id === `solana_${PENGU}`)
  const biggest = [...body.data]
    .sort((a: any, b: any) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd))
    .slice(0, 3)
  for (const p of biggest) delete p.attributes.reserve_in_usd
  const hits = parseSearch(body)
  const real = hits.find((h) => h.address === PENGU)!
  assert.ok(real.liquidityUsd !== null && real.liquidityUsd > 0, 'the rest of its pools are summed')
  // An unlisted token with the same name and about 3 times what the reported pools add up to: not 10 times smaller
  // than the namesake as far as the answer says, but the namesake's three biggest pools are unknown.
  const m = parseMarket(load('jup-token.json'), JUP)
  const own = Math.round((real.liquidityUsd as number) / 3)
  const copy = { ...m, coingeckoId: null, liquidityUsd: own, name: real.name, symbol: real.symbol }
  const c = lookalike(copy, hits)
  assert.notEqual(c.tone, 'good', `${c.title}: ${c.detail}`)
})
