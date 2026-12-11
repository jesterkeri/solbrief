import * as Notifications from 'expo-notifications'
import { useRootNavigationState, useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Alert } from 'react-native'

import { isValidEventId } from '@/features/brief/memo/solbrief-memo'
import { markHandled, wasHandled } from '@/features/brief/push/handled-taps'
import { setLastTap } from '@/features/brief/push/last-tap'
import { describeResponse, eventIdFromResponse, pushIdFromResponse } from '@/features/brief/push/notification-event-id'

// A tapped notification carries { eventId } in its data. Open that exact event card.
// Expo Router's documented pattern: the tap that launched the app (getLastNotificationResponse, kept
// until cleared) plus taps while it runs (addNotificationResponseReceivedListener). Both start only
// once the root navigator is ready, so a cold-start tap is not navigated into the void.
// Only plain strings and numbers go into the dedupe key; anything else (a malformed response) counts
// as missing, so building the key can never throw.
function keyPart(value: unknown): string | number | null {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) ? value : null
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
      const { eventId, source } = eventIdFromResponse(response)
      // One tap is one delivered notification: a tapped notification is removed from the shade
      // (autoDismiss defaults to true), so it cannot be tapped twice. The identifier alone is not
      // unique (Android uses a push's `tag`, or a message id that can be null), so the key adds the
      // send time, the event id and the pushId our backend puts in every push. The same tap seen
      // twice (getLastNotificationResponse and the listener) matches and acts once. Android
      // replaying an old launch intent is stopped natively (plugins/with-stale-notification-intent);
      // the record on disk is a second guard. A tap is recorded only once it was handled, so a
      // navigation that throws can be retried by the same tap's second delivery.
      const key = JSON.stringify([
        keyPart(response?.notification?.request?.identifier),
        keyPart(response?.notification?.date),
        eventId ?? null,
        pushIdFromResponse(response) ?? null,
      ])
      if (wasHandled(key)) {
        return
      }
      const shown = eventId ?? 'none'
      const record = (result: string) =>
        setLastTap({
          ...describeResponse(response),
          at: new Date().toISOString(),
          eventId: shown.length > 80 ? `${shown.slice(0, 80)}... (${shown.length} chars)` : shown,
          result,
          source,
        })
      if (!isValidEventId(eventId)) {
        remember(key)
        record('invalid event id')
        Alert.alert('Event not found', 'This notification does not point to a valid event.')
      } else {
        let opened = false
        try {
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
