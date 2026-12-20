// Codex token review round 3, finding 3: the screen searches the token's symbol and its name, each answer cached on its
// own, so one can be minutes older than the other. The same namesake pool can then come back with two reserves, and
// the copy check must not take the bigger one as fact. Built from the saved BONK search answer (bonk-search.json, its
// first pool and real tokens), with the namesake's symbol and name set to this token's and the reserve changed as each
// test says. Fails on b461cfb.
// Run: cd app && node --test src/features/token/data/codex-token-r3-copy-two-searches.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { lookalike, parseMarket, parseSearch } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
// This token as the screen has it: not listed on CoinGecko, $100,000 in all its pools.
const m = { ...parseMarket(load('jup-token.json'), JUP), coingeckoId: null, liquidityUsd: 100_000 }

// One search answer listing one pool of a namesake (another token with this one's symbol and name).
const answer = (reserve: string, poolId?: string) => {
  const f = load('bonk-search.json')
  const pool = f.data[0]
  if (poolId) pool.id = poolId
  pool.attributes.reserve_in_usd = reserve
  f.data = [pool]
  const base = f.included.find((t: { id: string }) => t.id === pool.relationships.base_token.data.id)
  base.attributes.symbol = m.symbol
  base.attributes.name = m.name
  return parseSearch(f, m.symbol)
}

test('3: the same pool at 11x in one answer and 4x in the other is not one clear figure, so no copy is called', () => {
  const c = lookalike(m, [...answer('1100000'), ...answer('400000')])
  assert.notEqual(c.tone, 'bad', `${c.title}: ${c.detail}`)
  assert.equal(c.tone, 'unknown', `${c.title}: ${c.detail}`)
  assert.match(c.detail, /did not report one clear figure for all its pools/)
})

test('3, the other order: the older answer second makes no difference', () => {
  const c = lookalike(m, [...answer('400000'), ...answer('1100000')])
  assert.equal(c.tone, 'unknown', `${c.title}: ${c.detail}`)
})

test('control: both answers agree on 11x, so the copy is still called', () => {
  const c = lookalike(m, [...answer('1100000'), ...answer('1100000')])
  assert.equal(c.title, 'May be a copy of another token')
})

// Overruled by Codex token r4 (3): the two answers can be read minutes apart, so their pools are not added into one
// figure; 6x in each read is not a copy (the case is now in codex-token-r4-copy-disjoint.test.ts).
test('two different pools of the namesake, one in each answer, are not added into one figure', () => {
  const c = lookalike(m, [
    ...answer('600000', 'solana_5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9'),
    ...answer('600000', 'solana_C8MRVea8EVmu91wRKL7qF3McdHk4FSyX9GjAL7L5oaSB'),
  ])
  assert.equal(c.tone, 'unknown', c.detail)
})
