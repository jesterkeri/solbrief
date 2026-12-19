import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { parseMarket } from './token-report.ts'

// Adversary round 12. Spec: "never a made-up, rounded-away, impossible or wrongly labelled number". The screen prints
// the token's total liquidity ("Liquidity, all pools") and, under "Biggest pools", each listed pool's reserve. The listed
// pools are part of all the pools, so together they cannot hold more than the total (r5 only compared the BIGGEST pool
// with the total). Real saved answer jup-token.json (2026-12-18): pools of $1.35M + $0.40M + $0.06M, total $2.96M.
// Only the totals are changed: $1.5M, still above the biggest pool ($1.35M) but below the three pools together ($1.81M).
// Run: cd app && node --test src/features/token/data/adversary-r12-pools-sum-over-total.test.ts
const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

test('control: the real answer keeps its total and its three pools', () => {
  const m = parseMarket(load('jup-token.json'), JUP)
  assert.equal(m.pools.length, 3)
  assert.ok(m.liquidityUsd! > m.pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0))
})

test('a total liquidity below the sum of the pools listed under it is not reported', () => {
  const token = load('jup-token.json')
  token.data.attributes.total_reserve_in_usd = '1500000'
  const m = parseMarket(token, JUP)
  const listed = m.pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0)
  assert.ok(listed > 1_800_000, 'control: the listed pools hold $1.8M')
  assert.equal(m.liquidityUsd, null, `printed total $${m.liquidityUsd} under pools that add up to $${listed}`)
})

test('a 24 h volume below the sum of the pools listed under it is not reported', () => {
  const token = load('jup-token.json')
  token.data.attributes.volume_usd.h24 = '1000000'
  const m = parseMarket(token, JUP)
  const listed = m.pools.reduce((s, p) => s + (p.volume24h ?? 0), 0)
  assert.ok(listed > 1_900_000, 'control: the listed pools traded $1.9M')
  assert.equal(m.volume24h, null, `printed volume $${m.volume24h} beside pools that traded $${listed}`)
})
