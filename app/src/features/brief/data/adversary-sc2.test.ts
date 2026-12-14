import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { BriefEvent } from './brief-types.ts'
import { describeEvent } from './describe-event.ts'

// Adversary sc2 against feat/app-screens 65eacc2.
const now = new Date('2026-12-11T14:05:00.000Z')
const texts = (e: BriefEvent) => {
  const v = describeEvent(e, now)
  return [v.title, ...v.chips, ...v.details.map((d) => d.value)]
}
const priceMove = (priceUsd: number): BriefEvent => ({
  evidence: { pctMove: 9, priceUsd, source: 'coingecko' },
  id: 'pm_a',
  observedAt: '2026-12-11T14:02:00.000Z',
  subject: { token: 'JUP' },
  type: 'price_move',
})
const withdrawal = (amountUsd: number): BriefEvent => ({
  evidence: { amountUsd, source: 'coingecko' },
  id: 'lw_a',
  observedAt: '2026-12-11T14:02:00.000Z',
  subject: { pool: 'P', token: 'JUP' },
  type: 'liquidity_withdrawal',
})
const reward = (rewardAmount: number): BriefEvent => ({
  evidence: { rewardAmount, rewardToken: 'SOL', source: 'superteam', title: 'Write a guide' },
  id: 'op_a',
  observedAt: '2026-12-11T14:02:00.000Z',
  subject: {},
  type: 'opportunity',
})

// A token priced just under a dollar (0.995 up to 1) is written "$1." : two significant digits are asked
// for, toFixed(2) rounds up to "1.00", and the trailing-zero strip then eats the zeros and leaves the dot.
test('a price just under $1 is not printed as "$1."', () => {
  for (const p of [0.996, 0.9965, 0.9999]) {
    const out = texts(priceMove(p))
    assert.ok(!out.some((t) => /\$\d+\.($|\s)/.test(t)), `price ${p}: ${JSON.stringify(out)}`)
  }
})

// Backend accepts these (collectors/liquidity.ts: usd >= 0 and a finite sum; numberOrUndefined reads "1e-7").
// Spec: a shown number is never NaN, Infinity, undefined or exponent text, and money is the value sent.
test('a finite amount is never printed as exponent text, "$0.0" or a dotted dollar', () => {
  for (const a of [1e-7, 0, 1e21, 1e300]) {
    const out = texts(withdrawal(a)).join(' | ')
    assert.ok(!/\d[eE][+-]?\d/.test(out), `amountUsd ${a}: ${out}`)
    assert.ok(!/\$0\.0(?!\d)/.test(out), `amountUsd ${a}: ${out}`)
  }
  for (const p of [1e-25, 1e21]) {
    const out = texts(priceMove(p)).join(' | ')
    assert.ok(!/\d[eE][+-]?\d/.test(out) && !/\$0\.(?!\d)/.test(out), `priceUsd ${p}: ${out}`)
  }
  const big = texts(reward(1e21)).join(' | ')
  assert.ok(!/\d[eE][+-]?\d/.test(big), `rewardAmount 1e21: ${big}`)
})

// Spec: "Every number shown is the value the backend sent (money keeps its fractions ...)".
test('a positive reward is never shown as 0', () => {
  const out = texts(reward(0.00004)).join(' | ')
  assert.ok(!/(^|[^\d.])0 SOL/.test(out), `rewardAmount 0.00004: ${out}`)
})

// PACKAGE_NAMES is a plain object, so a pkg named like an Object.prototype member prints its source.
test('a package name that is an Object.prototype member is printed as the name', () => {
  const e: BriefEvent = {
    evidence: { major: 3, source: 'npm', version: '3.0.0' },
    id: 'sdk_a',
    observedAt: '2026-12-11T08:30:00.000Z',
    subject: { pkg: 'constructor' },
    type: 'sdk_major',
  }
  const v = describeEvent(e, now)
  assert.ok(!v.title.includes('function'), v.title)
})
