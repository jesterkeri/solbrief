// Adversary round 5 (token checker). Real saved CoinGecko answer (jup-token.json), changed only where the test says so.
// Run: cd app && node --test src/features/token/data/adversary-r5-copy-liquidity.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, type TokenHit } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

// The real answer: total_reserve_in_usd is $2,955,161 (what the report prints as "Liquidity, all pools"), while the
// three top pools it lists hold $1,806,935 between them. The token has more pools than the three the answer lists.
// Spec: flagged only when another token has "at least 10x its liquidity". $20M is 6.8x the $2.96M the screen shows.
test('a namesake with 6.8x the liquidity the report shows is not "10x bigger", whatever the 3 listed pools sum to', () => {
  const m = { ...parseMarket(load('jup-token.json'), JUP), coingeckoId: null }
  assert.equal(Math.round(m.liquidityUsd!), 2_955_161)
  const hit: TokenHit = {
    address: 'So11111111111111111111111111111111111111112',
    coingeckoId: 'jupiter-other',
    liquidityUsd: 20_000_000,
    name: 'Jupiter',
    symbol: 'JUP',
  }
  const c = lookalike(m, [hit])
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
})
