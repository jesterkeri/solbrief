import * as Notifications from 'expo-notifications'
import { useRootNavigationState, useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Alert } from 'react-native'

import { isValidEventId } from '@/features/brief/memo/solbrief-memo'
import { markHandled, wasHandled } from '@/features/brief/push/handled-taps'
import { setLastTap } from '@/features/brief/push/last-tap'
import { describeResponse, type Field, fieldFromResponse } from '@/features/brief/push/notification-event-id'

// A tapped notification carries { eventId } in its data. Open that exact event card.
// Expo Router's documented pattern: the tap that launched the app (getLastNotificationResponse, kept
// until cleared) plus taps while it runs (addNotificationResponseReceivedListener). Both start only
// once the root navigator is ready, so a cold-start tap is not navigated into the void.
// Read everything the handler needs from the response in one place. Expo always gives a string
// identifier and action (or none) and a numeric date; a response with any other type is malformed and must not
// navigate, even with a valid eventId. A hostile object (throwing getter, proxy) makes this throw,
// and the caller treats that as malformed too.
function readTap(response: Notifications.NotificationResponse) {
  const identifier: unknown = response?.notification?.request?.identifier
  const date: unknown = response?.notification?.date
  const identifierOk = identifier == null || typeof identifier === 'string'
  const dateOk = date == null || (typeof date === 'number' && Number.isFinite(date))
  const action: unknown = response?.actionIdentifier
  const actionOk = action == null || typeof action === 'string'
  const event = fieldFromResponse(response, 'eventId')
  const push = fieldFromResponse(response, 'pushId')
  // Read here too (not only for the diagnostic), so a field that throws makes the whole tap unreadable.
  const described = describeResponse(response)
  const key = JSON.stringify([
    identifierOk ? (identifier ?? null) : null,
    dateOk ? (date ?? null) : null,
    keyPart(event),
    keyPart(push),
  ])
  // Expo gives every real tap an identifier and a date. A bad tap (one that only shows "Event not
  // found") without either cannot be told apart from other bad taps, so it is not deduped.
  const identified = typeof identifier === 'string' || (dateOk && typeof date === 'number')
  return {
    described,
    eventId: event.value,
    eventIdInvalid: event.state === 'invalid',
    identified,
    key,
    // A missing pushId is fine (a push sent by hand); an invalid one is not.
    pushOk: push.state !== 'invalid',
    source: event.source,
    wellFormed: identifierOk && dateOk && actionOk,
  }
}

// An invalid field gets a marker no real value can equal (real values are strings), so a bad tap
// never shares a key with a good one.
function keyPart(field: Field) {
  return field.state === 'invalid' ? { invalid: true } : (field.value ?? null)
}

function safeDescribe(response: Notifications.NotificationResponse) {
  try {
    return describeResponse(response)
  } catch {
    return { action: 'unreadable', contentKeys: [], remoteKeys: [] }
  }
}

// Saving the record is a guard, not the action: if storage fails, the tap still counts as opened.
function remember(key: string) {
  try {
    markHandled(key)
  } catch (error) {
    console.warn('Could not record a handled notification tap', error)
  }
}

export function useNotificationDeepLink() {
  const router = useRouter()
  const ready = !!useRootNavigationState()?.key

  useEffect(() => {
    if (!ready) {
      return
    }
    const handle = (response: Notifications.NotificationResponse) => {
      const notFound = () => Alert.alert('Event not found', 'This notification does not point to a valid event.')
      let tap: ReturnType<typeof readTap>
      try {
        tap = readTap(response)
      } catch {
        setLastTap({
          ...safeDescribe(response),
          at: new Date().toISOString(),
          eventId: null,
          result: 'unreadable response',
          source: 'none',
        })
        notFound()
        Notifications.clearLastNotificationResponseAsync().catch(() => {})
        return
      }
      const { eventId, key, source } = tap
      const opens = tap.wellFormed && tap.pushOk && isValidEventId(eventId)
      // A tap that opens a card is always deduped. One that only shows "Event not found" is deduped
      // only when it can be told apart from other bad taps; otherwise every bad tap would share one
      // key and only the first would ever show the error.
      const deduped = opens || (tap.wellFormed && tap.identified)
      // One key per delivered notification. The identifier alone is not unique (Android uses a
      // push's `tag`, or a message id that can be null), so the key adds the send time, the event id
      // and the pushId our backend puts in every push. A hand-sent push has no pushId, so two of them
      // with the same identifier, time and event would share a key. The same delivery seen twice
      // (getLastNotificationResponse and the listener, or Android replaying the launch intent in a
      // new process) matches and acts once. Our pushes keep autoDismiss's default (true), so a tapped
      // notification leaves the shade; one kept with autoDismiss false would open only on its first
      // tap. A tap is recorded only once it was handled, so a failed navigation can be retried.
      const handled = deduped ? wasHandled(key) : false
      if (handled === true) {
        return
      }
      const record = (result: string) =>
        setLastTap({
          ...tap.described,
          at: new Date().toISOString(),
          eventId: eventId ?? null, // setLastTap quotes and shortens it
          eventIdInvalid: tap.eventIdInvalid,
          result,
          source,
        })
      if (!opens || !isValidEventId(eventId)) {
        if (deduped) {
          remember(key)
        }
        record(!tap.wellFormed ? 'malformed response' : tap.pushOk ? 'invalid event id' : 'invalid push id')
        notFound()
      } else if (handled === null) {
        // The record could not be read and this process has not seen the tap, so it may be Android
        // replaying a launch tap that was already opened. Not opening it is the safer mistake: the
        // user sees why, and the launch response is kept, so it opens on a later attempt once the
        // record can be read (the effect runs again when the router changes). If storage stays
        // broken, taps keep showing this message instead of opening.
        record('tap record unreadable')
        Alert.alert('Could not open the event', 'The app could not check this notification. Try again.')
        return
      } else {
        let opened = false
        try {
          // expo-router queues the navigation; a throw here is what counts as failed. The routing
          // tests check the queued action really shows the card.
          router.navigate({ params: { id: eventId }, pathname: '/event/[id]' })
          opened = true
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          record(`navigation failed: ${message}`)
          Alert.alert('Could not open the event', message)
        }
        if (!opened) {
          // Keep the launch response: a cold-start tap exists only there, so clearing it now would
          // leave nothing for the next attempt (the effect runs again when the router changes).
          return
        }
        remember(key)
        record('opened event card')
      }
      // Cleanup only: the tap was handled. A failure here is logged, not shown.
      Notifications.clearLastNotificationResponseAsync().catch((error: unknown) =>
        console.warn('Could not clear the last notification response', error),
      )
    }
    const last = Notifications.getLastNotificationResponse()
    if (last) {
      handle(last)
    }
    const sub = Notifications.addNotificationResponseReceivedListener(handle)
    return () => sub.remove()
  }, [ready, router])
}
