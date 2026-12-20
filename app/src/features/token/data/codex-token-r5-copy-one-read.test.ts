// Codex token review round 5, blocker 1: the symbol and name searches are separate reads. A copy warning needs one
// read that by itself names the token like this one and reports ten times its liquidity; a name from one read and a
// reserve from another never make one, and two reads that call the same token different names leave it unknown.
// Built from the saved BONK search answer (bonk-search.json, its first pool and real tokens), with the base token's
// symbol, name, reserve and pool id changed as each test says. The first three fail on a06f68a.
// Run: cd app && node --test src/features/token/data/codex-token-r5-copy-one-read.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const m = { ...parseMarket(load('jup-token.json'), JUP), coingeckoId: null, liquidityUsd: 100_000 }
const A = 'solana_5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9'
const B = 'solana_C8MRVea8EVmu91wRKL7qF3McdHk4FSyX9GjAL7L5oaSB'
// One search answer listing one pool whose base token has the given symbol and name (null: the answer left it out).
const answer = (reserve: string, poolId: string, symbol: string, name: string | null, query: string) => {
  const f = load('bonk-search.json')
  const pool = f.data[0]
  pool.id = poolId
  pool.attributes.reserve_in_usd = reserve
  f.data = [pool]
  const base = f.included.find((t: { id: string }) => t.id === pool.relationships.base_token.data.id)
  base.attributes.symbol = symbol
  if (name === null) delete base.attributes.name
  else base.attributes.name = name
  return parseSearch(f, query)
}

test('1: the symbol answer leaves out the name at 0.6x, the name answer names it at 11x: that read alone is a copy', () => {
  const bySymbol = answer('60000', A, 'OTHER', null, m.symbol)
  const byName = answer('1100000', B, 'OTHER', m.name, m.name)
  const c = lookalike(m, [...bySymbol, ...byName])
  assert.equal(c.title, 'May be a copy of another token', `${c.title}: ${c.detail}`)
  assert.match(c.detail, /at least \$1\.10M across its pools/)
})

test('1, reverse: one read names it like this one at 0.5x, another calls it something else at 11x: not a copy', () => {
  const first = answer('50000', A, m.symbol, m.name, m.symbol)
  const second = answer('1100000', B, 'OTHER', 'Other token', m.name)
  const c = lookalike(m, [...first, ...second])
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
  assert.equal(c.tone, 'unknown', `${c.title}: ${c.detail}`)
  assert.match(c.detail, /one name for it in every read/)
})

test('1: 11x only in a read that left out the name, the name only in a read at 0.6x: not reported, never a copy', () => {
  const bySymbol = answer('1100000', A, 'OTHER', null, m.symbol)
  const byName = answer('60000', B, 'OTHER', m.name, m.name)
  const c = lookalike(m, [...bySymbol, ...byName])
  assert.equal(c.tone, 'unknown', `${c.title}: ${c.detail}`)
  assert.match(c.detail, /its name and that liquidity in one read/)
  assert.match(c.detail, new RegExp(m.name))
})

test('1, control: both reads name it alike and one of them is 11x: still a copy', () => {
  const c = lookalike(m, [
    ...answer('60000', A, m.symbol, m.name, m.symbol),
    ...answer('1100000', B, m.symbol, m.name, m.name),
  ])
  assert.equal(c.title, 'May be a copy of another token', `${c.title}: ${c.detail}`)
})

test('1, control: two reads that call it different names but are both small leave the check passed', () => {
  const c = lookalike(m, [
    ...answer('60000', A, m.symbol, m.name, m.symbol),
    ...answer('70000', B, 'OTHER', 'Other', m.name),
  ])
  assert.equal(c.tone, 'good', `${c.title}: ${c.detail}`)
})
