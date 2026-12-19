// Run: cd app && node --test src/features/token/data/adversary-r18-copy-invisible-and-unicode-form.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

// Adversary round 18. Spec: "a token sharing its name or symbol with another token that has at least 10x its
// liquidity, while this one has no CoinGecko coin id, is flagged 'May be a copy of another token'". Round 12 made a
// name that differs only by an invisible character count as the same name, but nameKey (token-report.ts) drops only
// the zero-width and bidi-embedding marks that visibleChar lists. Other characters a phone draws as nothing, and two
// spellings of the same letters (composed and decomposed accents), still make a look-alike a different name, so the
// real token's twin is told it has "No bigger token with this name".
// Real saved answers (trump-search.json, jup-token.json, 2026-12-18); only the copy's name and symbol are changed.
// The odd characters are written as code points, so an editor cannot strip them.
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const hits = parseSearch(load('trump-search.json'))
const cp = (n: number) => String.fromCodePoint(n)

const copyOf = (name: string, symbol: string) => ({
  ...parseMarket(load('jup-token.json'), JUP),
  coingeckoId: null,
  liquidityUsd: 1000,
  name,
  symbol,
})

test('control: the plain copy is flagged', () => {
  assert.equal(lookalike(copyOf('OFFICIAL TRUMP', 'TRUMP'), hits).tone, 'bad')
})

// Each of these is a character with no visible glyph, added to the real name and symbol.
const INVISIBLE: [string, number][] = [
  ['U+2066 left-to-right isolate', 0x2066],
  ['U+2069 pop directional isolate', 0x2069],
  ['U+061C arabic letter mark', 0x061c],
  ['U+034F combining grapheme joiner', 0x034f],
  ['U+180E mongolian vowel separator', 0x180e],
  ['U+3164 hangul filler', 0x3164],
]
for (const [what, code] of INVISIBLE) {
  test(`a copy whose name and symbol differ from the real ones only by ${what} is flagged`, () => {
    const c = lookalike(copyOf(`OFFICIAL${cp(code)} TRUMP`, `TRUMP${cp(code)}`), hits)
    assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
  })
}

test('a copy spelled with a decomposed accent is flagged against the same name with a composed accent', () => {
  const composed = [{ ...hits[0]!, name: `Caf${cp(0xe9)} Coin`, symbol: 'CAFE', liquidityUsd: 500_000 }]
  const c = lookalike(copyOf(`Cafe${cp(0x301)} Coin`, 'CAFE2'), composed)
  assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
})

// The comment on nameKey says it is "the same rule the search uses". The search (token-api.ts searchText) drops every
// leading "$" with the spaces after it; nameKey drops one "$" only, so "$ TRUMP" keeps a leading space and "$$TRUMP"
// keeps a "$", and neither equals "trump".
for (const symbol of ['$ TRUMP', '$$TRUMP']) {
  test(`a copy whose symbol is "${symbol}" is flagged against the real TRUMP`, () => {
    const c = lookalike(copyOf('Trump coin', symbol), hits)
    assert.equal(c.tone, 'bad', `${c.title}: ${c.detail}`)
  })
}
