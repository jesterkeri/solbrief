import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Alert } from 'react-native'

import { isValidEventId } from '@/features/brief/memo/solbrief-memo'

// A tapped notification carries { eventId } in its data. Open that exact event card.
// Covers both a cold start (the tap launched the app) and a tap while the app is running.
export function useNotificationDeepLink() {
  const router = useRouter()
  const response = Notifications.useLastNotificationResponse()
  const handled = useRef<string | null>(null)

  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
      return
    }
    const requestId = response.notification.request.identifier
    if (handled.current === requestId) {
      return
    }
    handled.current = requestId

    const eventId = response.notification.request.content.data?.eventId
    if (!isValidEventId(eventId)) {
      Alert.alert('Event not found', 'This notification does not point to a valid event.')
    } else {
      try {
        router.push({ params: { id: eventId }, pathname: '/event/[id]' })
      } catch (error) {
        Alert.alert('Could not open the event', error instanceof Error ? error.message : String(error))
      }
    }
    // Cleanup only: navigation already happened. A failure here is logged, not shown.
    Notifications.clearLastNotificationResponseAsync().catch((error: unknown) =>
      console.warn('Could not clear the last notification response', error),
    )
  }, [response, router])
}
