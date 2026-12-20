// Adversary round 44 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number", and
// parseChart's own rule: "a candle with an impossible number is dropped". It drops a candle whose high is under its open,
// close or low, but not the mirror case: a low ABOVE its open or close. A candle that opened at 0.20099 and closed at
// 0.19960 cannot have a low of 0.2012 (nothing traded below 0.2012, yet it closed under it). The candle is kept, so
// its close is printed as the last 4-hour close and its numbers go into the line and the 7-day high.
// Real saved answer (jup-chart.json, 2026-12-18); only the newest candle's low is changed, as the test says.
// Run: cd app && node --test src/features/token/data/adversary-r44-candle-low-above-close.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { parseChart } from './token-report.ts'

const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'

test('control: the saved answer has all 42 candles and the newest one is read as it is', () => {
  const cs = parseChart(load('jup-chart.json'), JUP)
  assert.equal(cs.length, 42)
  assert.equal(cs[cs.length - 1]!.close, 0.19960872754038753)
})

test('control: a candle whose high is under its close is dropped (the rule that exists)', () => {
  const doc = load('jup-chart.json')
  doc.data.attributes.ohlcv_list[0][2] = 0.19
  assert.equal(parseChart(doc, JUP).length, 41)
})

test('a candle whose low is above its own close and open is dropped', () => {
  const doc = load('jup-chart.json')
  const row = doc.data.attributes.ohlcv_list[0] // [t, open 0.20099, high 0.20143, low 0.19920, close 0.19960, volume]
  row[3] = 0.2012 // above the open and the close, under the high
  const cs = parseChart(doc, JUP)
  assert.equal(
    cs.length,
    41,
    `an impossible candle (low 0.2012, open 0.20099, close 0.19960) was kept: ${cs.length} candles`,
  )
})
