import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { chartStats, parseChart, share } from './token-report.ts'

// The days a chart covers, so a pool younger than a week is never written up as a week (adversary r10). Built from the
// real saved JUP chart (jup-chart.json): a young pool's answer is its newest candles only.
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const full = parseChart(load('jup-chart.json'), JUP)

test('a full week of candles covers 7 days, also with one candle dropped inside it', () => {
  assert.equal(chartStats(full)!.days, 7)
  assert.equal(chartStats(full.filter((_, i) => i !== 20))!.days, 7)
  // 41 candles: one 4-hour candle fewer than a full answer. Was 7 days; adversary r35 showed the oldest candle may hold
  // the week's high. With no opening date the pool may be younger, so it covers the 6 whole days it has; for a pool
  // known to be older the candle is missing, so the week is gapped (no line, no 7-day high).
  assert.equal(chartStats(full.slice(1))!.days, 6)
  const old = chartStats(full.slice(1), undefined, '2024-03-19T00:00:00Z')!
  assert.equal(old.days, 7)
  assert.equal(old.gapped, true)
  assert.equal(chartStats(full, undefined, '2024-03-19T00:00:00Z')!.gapped, false)
})

test('a pool that has traded for 3 days, or 2, covers that many days', () => {
  assert.equal(chartStats(full.slice(-18))!.days, 3)
  assert.equal(chartStats(full.slice(-12))!.days, 2)
})

test('a holder share is never rounded to nothing or to all of the supply', () => {
  assert.equal(share(0.004), 'under 0.01%')
  assert.equal(share(0), '0.00%')
  assert.equal(share(12.345), '12.35%')
  assert.equal(share(99.996), 'over 99.99%')
  assert.equal(share(100), '100.00%')
})
