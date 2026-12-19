// Adversary round 34 (token checker). Spec: "an answer that does not describe its pools' base and quote tokens is an
// error". parseSearch throws when a pool's base token is not described, and when a quote token is named but missing
// from `included`, but a pool with NO quote_token relationship at all (or one with no data) is read as a pool with
// no quote side: the answer is accepted and the namesake that is only the quote side of that pool never reaches
// the look-alike check, so "No bigger token with this name" passes without it (Codex token r2, 2 was the same
// hole for a quote token missing from `included`).
// Real saved answer bonk-search.json (2026-12-18), changed only where noted: the quote_token relationship is removed
// from the first pool, which is the case an answer that does not describe its quote token covers.
// Run: cd app && node --test src/features/token/data/adversary-r34-search-quote-not-described.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { parseSearch } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))

test('control: the real answer parses, and a quote token left out of `included` is already an error', () => {
  assert.ok(parseSearch(load('bonk-search.json'), 'bonk').length > 0)
  const body = load('bonk-search.json')
  body.included = body.included.filter((t: any) => t.id !== body.data[0].relationships.quote_token.data.id)
  assert.throws(() => parseSearch(body, 'bonk'), /not in the expected shape/)
})

test('a pool with no quote_token relationship is an answer that does not describe its quote token: an error', () => {
  const body = load('bonk-search.json')
  delete body.data[0].relationships.quote_token
  assert.throws(() => parseSearch(body, 'bonk'), /not in the expected shape/)
})

test('a pool whose quote_token relationship has no data is an error too', () => {
  const body = load('bonk-search.json')
  body.data[0].relationships.quote_token = { data: null }
  assert.throws(() => parseSearch(body, 'bonk'), /not in the expected shape/)
})
