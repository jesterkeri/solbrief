// Adversary round 36 (token checker). Spec: "a token sharing its name or symbol with another token that has at least
// 10x its liquidity, while this one has no CoinGecko coin id, is flagged". lookalike compares
// `h.liquidityUsd >= own * COPY_RATIO` in binary floating point, so a namesake holding exactly ten times the figure
// CoinGecko reports ("12345.02" against "123450.2") is missed: 12345.02 * 10 is 123450.20000000001 in JavaScript, and 123450.2 is not
// above it. The token is then given "No bigger token with this name" (a pass) instead of "May be a copy".
// Real saved answers (jup-token.json, bonk-search.json, 2026-12-18); only the liquidity figures are set, as the test says.
// Run: cd app && node --test src/features/token/data/adversary-r36-copy-exact-ten-times.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

test('a namesake with exactly ten times this token liquidity (123450.2 against 12345.02) is flagged as bigger', () => {
  const hits = parseSearch(load('bonk-search.json'))
  const real = hits.find((h) => h.address === 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')!
  assert.equal(real.name, 'Bonk')
  const bigger = hits.map((h) => (h === real ? { ...h, liquidityUsd: 123450.2, unreported: false } : h))
  const copy = {
    ...parseMarket(load('jup-token.json'), JUP),
    coingeckoId: null,
    liquidityUsd: 12345.02,
    name: 'Bonk',
    symbol: 'Bonk',
  }
  assert.equal(123450.2 >= 12345.02 * 10, false, 'control: this is the floating point fact the defect rests on')
  const c = lookalike(copy, bigger)
  assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
})
