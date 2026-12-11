import assert from 'node:assert/strict'
import { test } from 'node:test'

import { eventIdFromResponse, pushIdFromResponse } from './notification-event-id.ts'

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

test('an empty or non-string id in content.data does not hide a valid one in the Firebase data', () => {
  assert.deepEqual(eventIdFromResponse(tap({ eventId: '' }, { eventId: 'op_2' })), {
    eventId: 'op_2',
    source: 'remoteMessage.data',
  })
  assert.deepEqual(eventIdFromResponse(tap({ eventId: { toString: 1 } }, {})), { eventId: undefined, source: 'none' })
})

test('reads pushId from the same places as eventId', () => {
  assert.equal(pushIdFromResponse(tap({ eventId: 'e', pushId: 'p-1' })), 'p-1')
  assert.equal(pushIdFromResponse(tap({}, { body: JSON.stringify({ pushId: 'p-2' }) })), 'p-2')
  assert.equal(pushIdFromResponse(tap({ eventId: 'e' })), undefined)
})
