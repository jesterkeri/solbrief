// Run: cd app && node --test src/features/token/data/adversary-r12-copy-invisible-name.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

// Adversary round 12. Spec: "a token sharing its name or symbol with another token that has at least 10x its liquidity,
// while this one has no CoinGecko coin id, is flagged 'May be a copy of another token'". The search drops invisible
// characters and collapses spaces (token-api.ts searchText), so a name that differs from the real one only by a
// zero-width character or a doubled space looks identical on a phone. The comparison must treat them as the same name.
// Real saved answers (trump-search.json, jup-token.json, 2026-12-18); only the copy's name and symbol are changed.
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const hits = parseSearch(load('trump-search.json'))
const real = hits.find((h) => h.symbol === 'TRUMP' && h.name === 'OFFICIAL TRUMP')!

const copyOf = (name: string, symbol: string) => ({
  ...parseMarket(load('jup-token.json'), JUP),
  coingeckoId: null,
  liquidityUsd: 1000,
  name,
  symbol,
})

test('the real TRUMP is far bigger than the copy', () => {
  assert.ok(real.liquidityUsd! >= 10_000)
  assert.equal(lookalike(copyOf('OFFICIAL TRUMP', 'TRUMP'), hits).tone, 'bad')
})

test('a copy whose name and symbol differ from the real ones only by a zero-width character is flagged', () => {
  const c = lookalike(copyOf('OFFICIAL​ TRUMP', 'TRUMP​'), hits)
  assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
})

test('a copy whose name differs from the real one only by a doubled space is flagged', () => {
  const c = lookalike(copyOf('OFFICIAL  TRUMP', 'TRUMP2'), hits)
  assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
})

// Arguable, kept separate: the app's own search drops a leading "$" ("$TRUMP" is searched as "trump"), so the
// comparison should too.
test('a copy whose symbol is the real one with a leading $ is flagged', () => {
  const c = lookalike(copyOf('Trump coin', '$TRUMP'), hits)
  assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
})
