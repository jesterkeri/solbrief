import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fieldFromResponse } from './notification-event-id.ts'

// What the handler reads (it calls fieldFromResponse directly); kept here, as only tests use them.
const eventIdFromResponse = (response: Parameters<typeof fieldFromResponse>[0]) => {
  const { source, value } = fieldFromResponse(response, 'eventId')
  return { eventId: value, source }
}
const pushIdFromResponse = (response: Parameters<typeof fieldFromResponse>[0]) =>
  fieldFromResponse(response, 'pushId').value

const tap = (content: unknown, remoteData?: Record<string, unknown>) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: {
    request: {
      content: { data: content },
      identifier: 'r1',
      trigger: remoteData ? { remoteMessage: { data: remoteData } } : null,
    },
  },
})

test('reads eventId from content.data first', () => {
  assert.deepEqual(eventIdFromResponse(tap({ eventId: 'push_test_1' })), {
    eventId: 'push_test_1',
    source: 'content.data',
  })
})

test('falls back to the Firebase message data when Android displayed it', () => {
  assert.deepEqual(eventIdFromResponse(tap({}, { eventId: 'push_test_cold' })), {
    eventId: 'push_test_cold',
    source: 'remoteMessage.data',
  })
  assert.deepEqual(eventIdFromResponse(tap(null, { body: JSON.stringify({ eventId: 'op_1' }) })), {
    eventId: 'op_1',
    source: 'remoteMessage.data.body',
  })
})

test('reports none when no eventId exists anywhere, without throwing on junk', () => {
  assert.deepEqual(eventIdFromResponse(tap(null, { body: '{not json' })), { eventId: undefined, source: 'none' })
  assert.deepEqual(eventIdFromResponse({}), { eventId: undefined, source: 'none' })
})

// Changed in the adversary r16 fix: this used to fall through to the Firebase value. Data that
// disagrees between the two places is malformed, and a malformed tap never navigates (spec 4).
test('an empty or non-string id in content.data is invalid, and does not fall through to the Firebase data', () => {
  assert.deepEqual(eventIdFromResponse(tap({ eventId: '' }, { eventId: 'op_2' })), {
    eventId: undefined,
    source: 'content.data',
  })
  assert.deepEqual(eventIdFromResponse(tap({ eventId: { toString: 1 } }, {})), {
    eventId: undefined,
    source: 'content.data',
  })
})

test('reads pushId from the same places as eventId', () => {
  assert.equal(pushIdFromResponse(tap({ eventId: 'e', pushId: 'p-1' })), 'p-1')
  assert.equal(pushIdFromResponse(tap({}, { body: JSON.stringify({ pushId: 'p-2' }) })), 'p-2')
  assert.equal(pushIdFromResponse(tap({ eventId: 'e' })), undefined)
})
