import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

// Adversary round 10. "Missing or contradictory data is 'not reported' and never counts as a pass." Real saved answers
// (jup-token.json, pengu-search.json, 2026-12-18), changed only where each test says so.
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const PENGU = '2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv'

test('a same-name token whose liquidity CoinGecko did not report cannot be compared, so the check is not a pass', () => {
  // The search answer lists the real PENGU, but none of its pools carries reserve_in_usd.
  // Only the real PENGU stays in the answer (the other PENGU-named token in it is dropped), so it is the one to compare.
  const body = load('pengu-search.json')
  body.data = body.data.filter((p: any) => p.relationships.base_token.data.id === `solana_${PENGU}`)
  for (const p of body.data) delete p.attributes.reserve_in_usd
  const hits = parseSearch(body)
  const real = hits.find((h) => h.address === PENGU)!
  assert.equal(real.liquidityUsd, null)
  // An unlisted token with the same name and $1,000 in all its pools.
  const m = parseMarket(load('jup-token.json'), JUP)
  const copy = { ...m, coingeckoId: null, liquidityUsd: 1000, name: real.name, symbol: real.symbol }
  const c = lookalike(copy, hits)
  assert.notEqual(c.tone, 'good', `${c.title}: ${c.detail}`)
})
