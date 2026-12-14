// Adversary sc3 against feat/app-screens 225c0f4 (node --test).
import assert from 'node:assert/strict'
import test from 'node:test'

import { parseBrief } from './brief-types.ts'
import { describeEvent } from './describe-event.ts'

const base = { id: 'pm_1', observedAt: '2026-12-11T11:40:00.000Z', subject: { token: 'BONK' }, type: 'price_move' }

// Spec: "Never NaN, Infinity, undefined ... or a bare trailing dot". A move that rounds to nothing is "0%",
// but the title slices the sign off pct(), so "0%" becomes "%".
test('a price move that rounds to 0% does not title as "BONK is up %"', () => {
  for (const pctMove of [0.04, -0.04, 0]) {
    const v = describeEvent(
      { ...base, evidence: { pctMove, source: 'coingecko' } } as never,
      new Date('2026-12-11T14:05:00Z'),
    )
    assert.doesNotMatch(v.title, /(up|down) %/, `title was "${v.title}" for pctMove ${pctMove}`)
  }
})

// Contract: items[i].push is true only for the item whose id is brief.push. A body where they disagree
// must not name a second "Today's one".
test('parseBrief marks only the brief.push item as the push', () => {
  const mk = (id: string, push: boolean) => ({
    event: { ...base, id, evidence: { source: 'coingecko' } },
    push,
    reasons: [],
  })
  const b = parseBrief({
    items: [mk('a', true), mk('b', false)],
    now: '2026-12-11T14:05:00.000Z',
    push: 'b',
    sample: false,
  })
  assert.deepEqual(
    b.items.filter((i) => i.push).map((i) => i.event.id),
    ['b'],
  )
})
