// Adversary round 36 (token checker). Spec: "With any candle of the period missing, no line and no high are shown and
// the screen says part is missing", and "A pool with fewer days of history is described by the days it has".
// Round 35 marks a chart gapped when an OLD pool (opened months ago) is one candle short (41 of 42). Two or more of the
// oldest candles missing from the same old pool are not marked: the 1/6-day allowance only covers one candle, so
// `days` falls to 6 or fewer, `short` is false and `gapped` is false, and the pool is described as a pool with 6 days
// of history although its own opening date says otherwise.
// Candles are built with the repo's Candle type: 4-hour closes ending in the current candle, flat prices, volume 100.
// Run: cd app && node --test src/features/token/data/adversary-r36-old-pool-short-chart.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chartStats, type Candle } from './token-report.ts'

const CANDLE = 4 * 3600e3
const now = Date.parse('2026-12-18T10:30:00Z')
const open = Math.floor(now / CANDLE) * CANDLE
const OLD_POOL = '2024-03-19T03:11:43Z'
const candles = (n: number): Candle[] =>
  Array.from({ length: n }, (_, i) => ({ close: 1, high: 1.1, t: open - (n - 1 - i) * CANDLE, volume: 100 }))

test('control: 42 candles of an old pool are a whole week, not gapped', () => {
  const s = chartStats(candles(42), now, OLD_POOL)
  assert.equal(s?.days, 7)
  assert.equal(s?.gapped, false)
})

test('control: 41 candles of an old pool are gapped (round 35)', () => {
  assert.equal(chartStats(candles(41), now, OLD_POOL)?.gapped, true)
})

for (const n of [40, 38, 36]) {
  test(`an old pool with ${42 - n} of its 42 candles missing from the start is gapped`, () => {
    const s = chartStats(candles(n), now, OLD_POOL)
    assert.ok(s === null || s.gapped, `${n} candles of a pool opened in 2024 gave days=${s?.days}, gapped=${s?.gapped}`)
  })
}
