import '../global.css'

import { Tabs } from 'expo-router/js-tabs'
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { useAlertsSync } from '@/features/brief/push/alerts'
import '@/features/brief/push/push-notifications'
import { useNotificationDeepLink } from '@/features/brief/push/use-notification-deep-link'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { UpdateCardSpace } from '@/features/shell/data-access/use-update-card-space'
import { ShellUiTabBar } from '@/features/shell/ui/shell-ui-tab-bar'
import { ShellUiUpdateBanner } from '@/features/shell/ui/shell-ui-update-banner'

export default function Layout() {
  return (
    <AppProviders>
      <AppTabs />
    </AppProviders>
  )
}

function AppTabs() {
  const { backgroundColor } = useTheme()
  useNotificationDeepLink()
  useAlertsSync()
  const [space, setSpace] = useState(0)
  const cardSpace = useMemo(() => ({ setSpace, space }), [space])

  return (
    <UpdateCardSpace.Provider value={cardSpace}>
      <View style={{ flex: 1 }}>
        <Tabs
          // Back from a page opened on another tab returns to that tab, not to the first one (adversary r2: back from an event opened on Discover landed on Brief).
          backBehavior="history"
          screenOptions={{ headerShown: false, sceneStyle: { backgroundColor } }}
          tabBar={(props) => <ShellUiTabBar {...props} />}
        >
          <Tabs.Screen name="index" options={{ title: 'Brief' }} />
          <Tabs.Screen name="discover" options={{ title: 'Discover' }} />
          <Tabs.Screen name="wallet" options={{ title: 'Wallet' }} />
          {/* Not in the tab bar (shell-ui-tab-bar.tsx lists its tabs), but still a visible route. `href: null` marks
          the tab hidden, and expo-router 58 sends a focused hidden tab straight back to the first tab, so a
          notification tap that navigated here showed home instead of the event card. */}
          <Tabs.Screen name="event/[id]" options={{ title: 'Event' }} />
          {/* The token checker: not in the tab bar either, opened from the brief. */}
          <Tabs.Screen name="token" options={{ title: 'Token checker' }} />
          <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
        </Tabs>
        {/* Over every tab: a new version downloaded in the background (EAS Update), with a restart to use it. */}
        <ShellUiUpdateBanner />
      </View>
    </UpdateCardSpace.Provider>
  )
}
