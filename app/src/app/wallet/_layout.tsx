import { Stack } from 'expo-router/stack'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle } from '@/features/shell/ui/shell-ui-page-header'

export default function WalletLayout() {
  const { foregroundColor, navigationHeaderOptions } = useTheme()

  return (
    <Stack
      screenOptions={{
        gestureEnabled: true,
        ...navigationHeaderOptions,
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false, title: 'Wallet' }} />
      <Stack.Screen
        name="activity"
        options={{
          headerTitle: () => <ShellUiHeaderTitle foregroundColor={foregroundColor} title="Activity" />,
          title: 'Activity',
        }}
      />
      <Stack.Screen
        name="cluster"
        options={{
          headerTitle: () => <ShellUiHeaderTitle foregroundColor={foregroundColor} title="Cluster" />,
          title: 'Cluster',
        }}
      />
    </Stack>
  )
}
