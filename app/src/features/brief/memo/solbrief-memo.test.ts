import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildMaintainerMemo, isValidEventId, parseMaintainerMemo } from './solbrief-memo.ts'

test('builds and parses a maintainer memo round trip', () => {
  const memo = buildMaintainerMemo('lw_0123456789abcdef0123456789abcdef', 'planned_migration')
  assert.equal(memo, 'solbrief:v1:lw_0123456789abcdef0123456789abcdef:planned_migration')
  assert.deepEqual(parseMaintainerMemo(memo), {
    eventId: 'lw_0123456789abcdef0123456789abcdef',
    status: 'planned_migration',
  })
})

test('rejects event ids that would break the memo or the deep link', () => {
  for (const bad of ['', 'a:b', 'a/b', 'a b', 'x'.repeat(65), '../x', 'é']) {
    assert.equal(isValidEventId(bad), false, bad)
    assert.throws(() => buildMaintainerMemo(bad, 'investigating'))
  }
  assert.equal(isValidEventId('x'.repeat(64)), true)
})

test('rejects unknown statuses, including prototype keys', () => {
  assert.throws(() => buildMaintainerMemo('pm_1', 'toString' as never))
  assert.equal(parseMaintainerMemo('solbrief:v1:pm_1:toString'), null)
  assert.equal(parseMaintainerMemo('solbrief:v1:pm_1:hacked'), null)
})

test('parse rejects other prefixes, versions and extra fields', () => {
  assert.equal(parseMaintainerMemo('solbrief:v2:pm_1:not_us'), null)
  assert.equal(parseMaintainerMemo('other:v1:pm_1:not_us'), null)
  assert.equal(parseMaintainerMemo('solbrief:v1:pm_1:not_us:extra'), null)
  assert.equal(parseMaintainerMemo('solbrief:v1:pm_1'), null)
})
