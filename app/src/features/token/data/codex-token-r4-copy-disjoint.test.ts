// Codex token review round 4, blocker 3: the symbol and name searches are cached apart and can be read minutes apart.
// When each lists a different pool of a namesake, adding the two reserves gives a figure that may never have existed
// (liquidity can move from pool A to pool B between the reads), so it never makes a copy warning. Built from the saved
// BONK search answer (bonk-search.json, its first pool and real tokens), with the namesake's symbol and name set to
// this token's and the reserve and pool id changed as each test says. Fails on 90a9779.
// Run: cd app && node --test src/features/token/data/codex-token-r4-copy-disjoint.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const m = { ...parseMarket(load('jup-token.json'), JUP), coingeckoId: null, liquidityUsd: 100_000 }
const A = 'solana_5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9'
const B = 'solana_C8MRVea8EVmu91wRKL7qF3McdHk4FSyX9GjAL7L5oaSB'
const answer = (reserve: string, poolId: string) => {
  const f = load('bonk-search.json')
  const pool = f.data[0]
  pool.id = poolId
  pool.attributes.reserve_in_usd = reserve
  f.data = [pool]
  const base = f.included.find((t: { id: string }) => t.id === pool.relationships.base_token.data.id)
  base.attributes.symbol = m.symbol
  base.attributes.name = m.name
  return parseSearch(f, m.symbol)
}

test('3: pool A at 6x in one answer and pool B at 6x in the other is not 12x, so no copy is called', () => {
  const c = lookalike(m, [...answer('600000', A), ...answer('600000', B)])
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
  assert.equal(c.tone, 'unknown', `${c.title}: ${c.detail}`)
  assert.match(c.detail, /did not report all its pools in one read/)
})

test('3, control: one answer alone at 11x is still a copy, whatever the other lists', () => {
  const c = lookalike(m, [...answer('1100000', A), ...answer('200000', B)])
  assert.equal(c.title, 'May be a copy of another token', c.detail)
  assert.match(c.detail, /at least \$1\.10M across its pools/)
})

test('3, control: two answers that together stay under 10x still pass', () => {
  const c = lookalike(m, [...answer('300000', A), ...answer('300000', B)])
  assert.equal(c.tone, 'good', `${c.title}: ${c.detail}`)
})
