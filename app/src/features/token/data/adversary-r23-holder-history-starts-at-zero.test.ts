// Adversary round 23 (token checker). Spec: "Real data or a clear error; never a made-up, rounded-away, impossible or
// wrongly labelled number" and "Holders ... the holder count's trend over 30 days". Round 22 settled that a day of no
// holders is "a snapshot CoinGecko did not fill, not a token everyone sold: a traded token always has holders", and
// refused a history that ENDS on 0. The same unfilled snapshot at the START of the 30 days passes every guard
// (holderHistoryProblem only reads the newest point), and holderTrend turns it into a trend with no percentage that
// the screen writes as "824,109 holders, from 0 in 29 days": a token that had no holders a month ago and is said so.
// Real saved answers (jup-info.json counting 824,109 holders, docs-pippin-holderchart.json), only the first point's
// count changed to 0.
// Run: cd app && node --test src/features/token/data/adversary-r23-holder-history-starts-at-zero.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { holderHistoryProblem, holderTrend, parseHolderChart, parseInfo } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const DAY = 86_400_000

test('a holder history that starts on 0 holders is not shown as "from 0" beside details that count 824,109', () => {
  const info = parseInfo(load('jup-info.json'), JUP)
  assert.equal(info.holders?.count, 824109)
  const saved = load('docs-pippin-holderchart.json')
  saved.meta.token.address = JUP
  const end = Date.parse('2026-12-18T00:00:00Z')
  saved.data.attributes.token_holders_list = Array.from({ length: 30 }, (_, i) => [
    new Date(end - (29 - i) * DAY).toISOString(),
    i === 0 ? 0 : 824109 - (29 - i) * 10,
  ])
  const points = parseHolderChart(saved, JUP)
  const problem = holderHistoryProblem(points, end + 3_600_000, info.holders!.count)
  const trend = holderTrend(points)
  // Either the history is refused, or the leading empty day is not read as the start of the trend.
  assert.ok(
    problem !== null || trend === null || trend.from >= 1,
    `shown as "${trend?.to} holders, from ${trend?.from} in ${trend?.days} days"`,
  )
})
