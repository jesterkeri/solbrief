import '../global.css'

import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { useAlertsSync } from '@/features/brief/push/alerts'
import '@/features/brief/push/push-notifications'
import { useNotificationDeepLink } from '@/features/brief/push/use-notification-deep-link'
import { useTheme } from '@/features/shell/data-access/use-theme'

export default function Layout() {
  return (
    <AppProviders>
      <AppTabs />
    </AppProviders>
  )
}

function AppTabs() {
  const { backgroundColor, isDark, mutedColor, tintColor } = useTheme()
  useNotificationDeepLink()
  useAlertsSync()

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor },
        tabBarActiveTintColor: tintColor,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: mutedColor,
        tabBarStyle: {
          backgroundColor,
          borderTopColor: isDark ? '#1F2937' : '#E5E7EB',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'newspaper' : 'newspaper-outline'} size={size} />
          ),
          title: 'Brief',
        }}
      />
      <Tabs.Screen
        name="wallet"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'wallet' : 'wallet-outline'} size={size} />
          ),
          title: 'Wallet',
        }}
      />
      {/* No tab button, but still a visible route. `href: null` marks the tab hidden, and expo-router
          58 sends a focused hidden tab straight back to the first tab, so a notification tap that
          navigated here showed home instead of the event card. */}
      <Tabs.Screen name="event/[id]" options={{ tabBarButton: () => null, title: 'Event' }} />
      <Tabs.Screen
        name="settings"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'settings' : 'settings-outline'} size={size} />
          ),
          title: 'Settings',
        }}
      />
    </Tabs>
  )
}
