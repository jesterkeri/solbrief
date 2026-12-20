// Adversary round 44 (token checker). Spec: "Real data or a clear error; never a made-up, rounded-away, impossible or
// wrongly labelled number." Round 19 stopped usd() printing dust as "$0.00" ("<$0.01" instead), but the copy warning
// prints the bigger token's liquidity with usdAtLeast(), which rounds DOWN to two decimals and was left out: a namesake
// holding $0.006 across its pools is printed "at least $0.00 across its pools", a figure rounded away to nothing, in
// the very sentence that says it is the bigger token. A token whose pools were drained to $0 (a rug) beside a namesake
// with a few dust cents is the realistic way in: any positive namesake figure is at least ten times zero.
// Real saved answers (jup-token.json, bonk-search.json, 2026-12-18); only the liquidity figures are set, as the test says.
// Run: cd app && node --test src/features/token/data/adversary-r44-copy-dust-rounded-to-zero.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch, usdAtLeast } from './token-report.ts'

const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

const warn = (own: number, theirs: number) => {
  const hits = parseSearch(load('bonk-search.json'))
  const real = hits.find((h) => h.address === 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')!
  assert.equal(real.name, 'Bonk')
  const bigger = hits.map((h) => (h === real ? { ...h, liquidityUsd: theirs, unreported: false } : h))
  const copy = {
    ...parseMarket(load('jup-token.json'), JUP),
    coingeckoId: null,
    liquidityUsd: own,
    name: 'Bonk',
    symbol: 'Bonk',
  }
  return lookalike(copy, bigger)
}

test('control: dust the usd() way is "<$0.01", never "$0.00" (round 19)', () => {
  const c = warn(0.0004, 0.006)
  assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
  assert.match(c.detail, /against <\$0\.01 in all/)
})

test('a namesake with $0.006 across its pools is not printed as "at least $0.00"', () => {
  const c = warn(0.0004, 0.006)
  assert.equal(c.title, 'May be a copy of another token')
  assert.doesNotMatch(c.detail, /at least \$0\.00 /, `${c.detail} (usdAtLeast(0.006) = ${usdAtLeast(0.006)})`)
})

test('a namesake with a few dust cents beside a token drained to $0 is not "at least $0.00" either', () => {
  const c = warn(0, 0.004)
  assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
  assert.doesNotMatch(c.detail, /at least \$0\.00 /, c.detail)
})
