import { Stack } from 'expo-router/stack'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle } from '@/features/shell/ui/shell-ui-page-header'

export default function SettingsLayout() {
  const { foregroundColor, navigationHeaderOptions } = useTheme()

  return (
    <Stack
      screenOptions={{
        gestureEnabled: true,
        ...navigationHeaderOptions,
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false, title: 'Settings' }} />
      <Stack.Screen
        name="cluster"
        options={{
          headerTitle: () => <ShellUiHeaderTitle foregroundColor={foregroundColor} title="Cluster" />,
          title: 'Cluster',
        }}
      />
      <Stack.Screen
        name="push-test"
        options={{
          headerTitle: () => <ShellUiHeaderTitle foregroundColor={foregroundColor} title="Notification test" />,
          title: 'Notification test',
        }}
      />
      <Stack.Screen name="replay" options={{ headerTitle: '', title: 'Demo replay' }} />
    </Stack>
  )
}
