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
  // 41 candles: one 4-hour candle fewer than a full answer.
  assert.equal(chartStats(full.slice(1))!.days, 7)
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
