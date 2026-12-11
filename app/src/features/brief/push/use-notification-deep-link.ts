import * as Notifications from 'expo-notifications'
import { useRootNavigationState, useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Alert } from 'react-native'

import { isValidEventId } from '@/features/brief/memo/solbrief-memo'
import { markHandled, wasHandled } from '@/features/brief/push/handled-taps'
import { setLastTap } from '@/features/brief/push/last-tap'
import { describeResponse, eventIdFromResponse } from '@/features/brief/push/notification-event-id'

// A tapped notification carries { eventId } in its data. Open that exact event card.
// Expo Router's documented pattern: the tap that launched the app (getLastNotificationResponse, kept
// until cleared) plus taps while it runs (addNotificationResponseReceivedListener). Both start only
// once the root navigator is ready, so a cold-start tap is not navigated into the void.
export function useNotificationDeepLink() {
  const router = useRouter()
  const ready = !!useRootNavigationState()?.key

  useEffect(() => {
    if (!ready) {
      return
    }
    const handle = (response: Notifications.NotificationResponse) => {
      const { eventId, source } = eventIdFromResponse(response)
      // The identifier alone is not unique per tap: Android uses a push's `tag`, or a message id that
      // can be null. Its time plus the event id tells two taps apart; the same tap seen twice (the
      // launch replay and the listener, or Android replaying the launch tap in a new process after
      // restoring the app from Recents) still matches, because handled keys are kept on disk.
      const key = JSON.stringify([response.notification.request.identifier, response.notification.date, eventId])
      if (wasHandled(key)) {
        return
      }
      markHandled(key)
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
        record('invalid event id')
        Alert.alert('Event not found', 'This notification does not point to a valid event.')
      } else {
        try {
          router.navigate({ params: { id: eventId }, pathname: '/event/[id]' })
          record('opened event card')
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          record(`navigation failed: ${message}`)
          Alert.alert('Could not open the event', message)
        }
      }
      // Cleanup only: navigation already happened. A failure here is logged, not shown.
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
