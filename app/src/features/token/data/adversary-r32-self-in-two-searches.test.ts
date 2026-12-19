// Adversary round 32 (token checker). Spec: "Missing or contradictory data is 'not reported'", "a real token is never
// flagged" and "Look-alike: ... while this one has no CoinGecko coin id, is flagged".
// The screen searches twice (the token's symbol and its name) and hands lookalike() both answers joined
// (token-feature-check.tsx Loaded: `searches.flatMap((s) => s.data ?? [])`). lookalike() reads this token's own listing
// with `hits.find(...)`, so only the FIRST listing is checked: a second listing from the other search that says the token
// is a CoinGecko coin (adversary r12), or holds far more than the token's total (adversary r31), is never looked at,
// and the token is called "May be a copy of another token".
// Run: cd app && node --test src/features/token/data/adversary-r32-self-in-two-searches.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, type TokenHit } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const WSOL = 'So11111111111111111111111111111111111111112'

const bigger: TokenHit = { address: WSOL, coingeckoId: null, liquidityUsd: 20_000_000, name: 'Jupiter', symbol: 'JUP' }
const selfHit = (liq: number, id: string | null): TokenHit => ({
  address: JUP,
  coingeckoId: id,
  liquidityUsd: liq,
  name: 'Jupiter',
  symbol: 'JUP',
})
const market = () => ({ ...parseMarket(load('jup-token.json'), JUP), coingeckoId: null, liquidityUsd: 100_000 })

test('control: one listing of itself that is consistent leaves the copy call', () => {
  assert.equal(lookalike(market(), [selfHit(50_000, null), bigger]).tone, 'bad')
})

test('the name search lists this token as a CoinGecko coin while the symbol search does not: the answers disagree, not a copy', () => {
  // symbol search: [self (no coin id), bigger]; name search: [self (coin id)].
  const hits = [selfHit(50_000, null), bigger, selfHit(50_000, 'jupiter-exchange-solana')]
  const c = lookalike(market(), hits)
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
})

test('the name search lists this token with $3M in its pools against a total of $100,000: contradiction, not a copy', () => {
  const hits = [selfHit(50_000, null), bigger, selfHit(3_000_000, null)]
  const c = lookalike(market(), hits)
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
})
