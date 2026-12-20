// Adversary round 44 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number".
// Codex token r1 (14) made every place on the screen print a thin token's liquidity with liquidityText(), so a token
// holding $49,996 is never rounded up to "$50.0K", the very line the "Thin liquidity" check says it is under. The copy
// warning was left on plain usd(): it prints the same figure as "against $50.0K in all of this one's pools" while the
// check above it and the Market table say $49,996.
// Real saved answers (jup-token.json, bonk-search.json, 2026-12-18); only the liquidity figures are set, as the test says.
// Run: cd app && node --test src/features/token/data/adversary-r44-copy-rounds-thin-token-up-to-the-line.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, liquidityText, lookalike, parseMarket, parseSearch, RULES } from './token-report.ts'

const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

const scene = (own: number, theirs: number) => {
  const hits = parseSearch(load('bonk-search.json'))
  const real = hits.find((h) => h.address === 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')!
  const bigger = hits.map((h) => (h === real ? { ...h, liquidityUsd: theirs, unreported: false } : h))
  const m = {
    ...parseMarket(load('jup-token.json'), JUP),
    coingeckoId: null,
    liquidityUsd: own,
    name: 'Bonk',
    symbol: 'Bonk',
  }
  return { copy: lookalike(m, bigger), m }
}

test('control: the thin-liquidity check and the Market table print $49,996 as $49,996', () => {
  const { copy, m } = scene(49_996, 600_000)
  assert.equal(liquidityText(49_996), '$49,996')
  const thin = checks(m, null, Date.parse('2026-12-19T12:00:00Z'), copy).find((c) => c.title === 'Thin liquidity')!
  assert.match(thin.detail, /^\$49,996 of it sits in all its pools/)
  assert.equal(copy.tone, 'bad', `${copy.title}: ${copy.detail}`)
})

test('the copy warning prints the same $49,996, not "$50.0K" (the line the token is under)', () => {
  const { copy } = scene(49_996, 600_000)
  assert.ok(49_996 < RULES.thinLiquidityUsd)
  assert.doesNotMatch(copy.detail, /against \$50\.0K in all/, copy.detail)
  assert.match(copy.detail, /against \$49,996 in all/, copy.detail)
})
