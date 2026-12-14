import assert from 'node:assert/strict'
import { test } from 'node:test'

import { describeResponse } from './notification-event-id.ts'

// Adversary r27. Spec item 8: what the app could not read, including a data container of the wrong type,
// is shown as unknown (describeResponse gives null), never as an empty list ("none").
const wrong = (r: unknown) => describeResponse(r as never)

test('content of the wrong type: data keys are unknown, not none', () => {
  assert.equal(wrong({ notification: { request: { content: 'x' } } }).contentKeys, null)
})
test('trigger of the wrong type: android data keys are unknown, not none', () => {
  assert.equal(wrong({ notification: { request: { trigger: 'x' } } }).remoteKeys, null)
})
test('remoteMessage of the wrong type: android data keys are unknown, not none', () => {
  assert.equal(wrong({ notification: { request: { trigger: { remoteMessage: 5 } } } }).remoteKeys, null)
})
test('request of the wrong type: both key lists are unknown', () => {
  const d = wrong({ notification: { request: 'x' } })
  assert.equal(d.contentKeys, null)
  assert.equal(d.remoteKeys, null)
})
test('notification of the wrong type: both key lists are unknown', () => {
  const d = wrong({ notification: 7 })
  assert.equal(d.contentKeys, null)
  assert.equal(d.remoteKeys, null)
})
