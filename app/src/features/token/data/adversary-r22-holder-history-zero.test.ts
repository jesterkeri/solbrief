// Adversary round 22 (token checker). Spec: "Real data or a clear error; never a made-up, rounded-away, impossible or
// wrongly labelled number" and "Holders ... the holder count's trend over 30 days". Round 16 refuses a holder history
// whose newest count is more than 1.5 times off the count in the token's details, but only when both are above zero.
// A history that ends on 0 holders, beside details that count 824,109 holders (the saved JUP answer), is the widest
// possible disagreement and still passes, so the screen writes "0 holders, down 100.0% in 29 days".
// Real saved answers (jup-info.json, docs-pippin-holderchart.json), the history's last point changed to 0.
// Run: cd app && node --test src/features/token/data/adversary-r22-holder-history-zero.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { holderHistoryProblem, holderTrend, parseHolderChart, parseInfo } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const DAY = 86_400_000

test('a holder history that ends on 0 holders is not shown beside details that count 824,109', () => {
  const info = parseInfo(load('jup-info.json'), JUP)
  assert.equal(info.holders?.count, 824109)
  const saved = load('docs-pippin-holderchart.json')
  saved.meta.token.address = JUP
  const end = Date.parse('2026-12-18T00:00:00Z')
  saved.data.attributes.token_holders_list = Array.from({ length: 30 }, (_, i) => [
    new Date(end - (29 - i) * DAY).toISOString(),
    i === 29 ? 0 : 824109 - i * 10,
  ])
  const points = parseHolderChart(saved, JUP)
  assert.equal(points[points.length - 1]!.count, 0)
  const problem = holderHistoryProblem(points, end + 3_600_000, info.holders!.count)
  const trend = holderTrend(points)!
  assert.notEqual(
    problem,
    null,
    `shown as "${trend.to} holders, down ${Math.abs(trend.pct!).toFixed(1)}% in ${trend.days} days"`,
  )
})
