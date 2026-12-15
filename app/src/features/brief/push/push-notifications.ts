import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'

import { within } from '@/features/brief/push/within'

export const BRIEF_CHANNEL_ID = 'brief'

// Show the notification even when the app is in the foreground. Guarded: this runs when the root
// layout loads, so a throw here would stop the app from starting (adversary r41).
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  })
} catch (error) {
  console.warn('Could not set the foreground notification handler', error)
}

export type PushRegistration = { status: 'granted'; token: string } | { status: 'error'; message: string }

// `ask: false` never shows Android's permission prompt (used when the app starts).
export async function registerForPushNotifications({ ask = true }: { ask?: boolean } = {}): Promise<PushRegistration> {
  if (!Device.isDevice) {
    return { message: 'Push notifications need a physical Android device.', status: 'error' }
  }

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(BRIEF_CHANNEL_ID, {
        importance: AndroidImportance.HIGH,
        name: 'Your brief',
      })
    }

    const current = await Notifications.getPermissionsAsync()
    const permission = current.granted || !ask ? current : await Notifications.requestPermissionsAsync()
    if (!permission.granted) {
      return { message: 'Notifications are turned off for Sol Brief in Android settings.', status: 'error' }
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined
    if (!projectId) {
      return { message: 'This build has no EAS project id, so it cannot get a push token.', status: 'error' }
    }

    const { data } = await within(
      15_000,
      'the notification service did not answer. Check your connection and try again.',
      Notifications.getExpoPushTokenAsync({ projectId }),
    )
    return { status: 'granted', token: data }
  } catch (error) {
    return {
      message: `Could not set up notifications: ${error instanceof Error ? error.message : String(error)}`,
      status: 'error',
    }
  }
}
