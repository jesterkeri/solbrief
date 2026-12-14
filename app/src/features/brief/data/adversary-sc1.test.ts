import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { BriefEvent } from './brief-types.ts'
import { describeEvent } from './describe-event.ts'

const now = new Date('2026-12-11T14:05:00.000Z')

// The backend stores rewardAmount as any finite number the Superteam listing gives
// (backend/src/collectors/superteam.ts, a297fc5: numberOrUndefined), so a fractional reward is allowed.
const listing = (rewardAmount: number, rewardToken: string): BriefEvent =>
  ({
    evidence: { rewardAmount, rewardToken, source: 'superteam', title: 'Write a guide' },
    id: 'op_a',
    observedAt: '2026-12-11T14:02:00.000Z',
    subject: {},
    type: 'opportunity',
  }) as BriefEvent

test('a fractional reward is shown as it is, not rounded to another amount', () => {
  const half = describeEvent(listing(0.5, 'SOL'), now)
  assert.ok(!half.chips.includes('1 SOL'), `chips: ${JSON.stringify(half.chips)}`)
  assert.ok(
    half.chips.some((c) => c.startsWith('0.5')),
    `chips: ${JSON.stringify(half.chips)}`,
  )
  const small = describeEvent(listing(0.4, 'SOL'), now)
  assert.ok(!small.chips.includes('0 SOL'), `chips: ${JSON.stringify(small.chips)}`)
  const mid = describeEvent(listing(2.5, 'SOL'), now)
  assert.ok(!mid.details.some((d) => d.value === '3 SOL'), `details: ${JSON.stringify(mid.details)}`)
})
