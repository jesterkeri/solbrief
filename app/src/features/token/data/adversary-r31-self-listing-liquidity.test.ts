// Adversary round 31 (token checker). Spec: "Missing or contradictory data is 'not reported'" and "Look-alike: a token
// sharing its name or symbol with another token that has at least 10x its liquidity ... is flagged". Real saved answer
// (jup-token.json, 18 Dec 2026), changed only where the test says so.
// The look-alike search lists THIS token too, with the pools it found for it: a lower bound of its real liquidity.
// When that is far above the total the token answer gives, the two answers contradict (parseMarket already refuses a
// total below the pools listed under it, adversary r5, r12). The check then compares a namesake against a figure that
// is known to be too low and calls the token a copy, printing "$X against $1.00K in all of this one's pools" while the
// same search says its pools hold at least $3M.
// Run: cd app && node --test src/features/token/data/adversary-r31-self-listing-liquidity.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, type TokenHit } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const WSOL = 'So11111111111111111111111111111111111111112'

const bigger: TokenHit = { address: WSOL, coingeckoId: null, liquidityUsd: 20_000_000, name: 'Jupiter', symbol: 'JUP' }
const selfHit = (liq: number): TokenHit => ({
  address: JUP,
  coingeckoId: null,
  liquidityUsd: liq,
  name: 'Jupiter',
  symbol: 'JUP',
})

test('control: with no listing of itself, $20M against $1,000 is a copy', () => {
  const m = { ...parseMarket(load('jup-token.json'), JUP), coingeckoId: null, liquidityUsd: 1000 }
  assert.equal(lookalike(m, [bigger]).tone, 'bad')
})

test('a search that lists this token with $3M in its pools contradicts a total of $1,000: not a copy call', () => {
  const m = { ...parseMarket(load('jup-token.json'), JUP), coingeckoId: null, liquidityUsd: 1000 }
  const c = lookalike(m, [bigger, selfHit(3_000_000)])
  // 20M is 6.7x the 3M the search itself shows for this token, so it is not even 10x bigger on that figure.
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
})
