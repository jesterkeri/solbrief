// Codex token review round 6, blocker 2: when the token answer gives no name, the symbol stands in for it and is not
// a name to compare. A namesake needs a shared symbol, or a name both answers actually gave. Built from the saved JUP
// token answer (jup-token.json) and BONK search answer (bonk-search.json, its first pool and real tokens), with the
// symbols, names and reserve changed as each test says. The first fails on 68c17b4.
// Run: cd app && node --test src/features/token/data/codex-token-r6-copy-fallback-name.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
// This token: symbol ALPHA, and the answer's name as given (null: left out).
const market = (name: string | null) => {
  const f = load('jup-token.json')
  f.data.attributes.symbol = 'ALPHA'
  if (name === null) delete f.data.attributes.name
  else f.data.attributes.name = name
  return { ...parseMarket(f, JUP), coingeckoId: null, liquidityUsd: 100_000 }
}
// A search answer with one pool at 11x whose base token has the given symbol and name (null: left out).
const answer = (symbol: string, name: string | null) => {
  const f = load('bonk-search.json')
  const pool = f.data[0]
  pool.attributes.reserve_in_usd = '1100000'
  f.data = [pool]
  const base = f.included.find((t: { id: string }) => t.id === pool.relationships.base_token.data.id)
  base.attributes.symbol = symbol
  if (name === null) delete base.attributes.name
  else base.attributes.name = name
  return parseSearch(f, 'ALPHA')
}

test('2: an unnamed ALPHA is not a copy of BETA, whose name is ALPHA: the symbol only stood in for a name', () => {
  const c = lookalike(market(null), answer('BETA', 'ALPHA'))
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
  assert.equal(c.title, 'No bigger token with this name', c.detail)
})

test('2, control: the same with the name ALPHA given is a copy', () => {
  const c = lookalike(market('ALPHA'), answer('BETA', 'ALPHA'))
  assert.equal(c.title, 'May be a copy of another token', `${c.title}: ${c.detail}`)
})

test('2, control: a shared symbol still counts with no name on either side', () => {
  const c = lookalike(market(null), answer('ALPHA', null))
  assert.equal(c.title, 'May be a copy of another token', `${c.title}: ${c.detail}`)
})
