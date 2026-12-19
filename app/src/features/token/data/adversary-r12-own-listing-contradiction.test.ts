import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

// Adversary round 12. Spec: "a real token is never flagged" and "Missing or contradictory data is 'not reported'".
// The search answer that the look-alike check reads lists this very token WITH its CoinGecko coin id, while the token
// answer carries none: the two answers contradict, and one of them says this is a listed (real) token. The check must
// not call it a copy ("bad"). Real saved answers (trump-search.json, jup-token.json, 2026-12-18); only the token answer's
// coin id is removed, and its liquidity set to $1,000 so the real TRUMP is far bigger.
// Run: cd app && node --test src/features/token/data/adversary-r12-own-listing-contradiction.test.ts
const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

test('a token the search lists as a CoinGecko coin is not flagged as a copy because its own answer lacks the id', () => {
  const search = load('trump-search.json')
  // The saved TRUMP search lists "TrumpWars" with a coin id (trump-wars); use it as this token.
  const listed = search.included.find((t: any) => t.attributes.coingecko_coin_id === 'trump-wars')
  assert.ok(listed, 'control: the search lists a token with a coin id')
  const hits = parseSearch(search)
  const own = hits.find((h) => h.address === listed.attributes.address)!
  assert.ok(own.coingeckoId, 'control: the hit carries the coin id')
  const m = {
    ...parseMarket(load('jup-token.json'), JUP),
    address: own.address,
    coingeckoId: null,
    liquidityUsd: 1000,
    name: own.name,
    symbol: 'TRUMP',
  }
  const real = hits.find((h) => h.symbol === 'TRUMP' && h.name === 'OFFICIAL TRUMP')!
  assert.ok(real.liquidityUsd! >= 10_000, 'control: the real TRUMP is far bigger')
  const c = lookalike(m, hits)
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
})
