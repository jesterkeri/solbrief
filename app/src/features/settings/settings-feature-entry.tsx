import Constants from 'expo-constants'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Link, router } from 'expo-router'
import { Card } from 'heroui-native/card'
import { Pressable, Text, View } from 'react-native'

import { $profile, $replay, saveProfile } from '@/features/brief/data/profile-store'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'
import { SettingsUiAlerts } from '@/features/settings/settings-ui-alerts'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiThemeSwitcher } from '@/features/shell/ui/shell-ui-theme-switcher'

export function SettingsFeatureEntry() {
  const { tintColor } = useTheme()
  const appName = Constants.expoConfig?.name ?? 'App'
  // From the app config, not package.json: importing package.json shipped all of it in the bundle.
  const appVersion = Constants.expoConfig?.version ?? 'unknown'

  return (
    <ShellUiPage contentClassName="flex-1 justify-between gap-0">
      <View className="gap-6">
        <Text className="pt-2 text-sm font-bold text-muted">FOR JUDGES</Text>
        <Link asChild href="/settings/replay">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="play-circle-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">Demo replay</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">Replay the 11 Dec batch on a fixed clock.</Card.Description>
            </Card>
          </Pressable>
        </Link>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            $replay.set(null)
            saveProfile({ ...$profile.get(), done: false })
            router.navigate('/')
          }}
        >
          <Card className="gap-2 p-5">
            <View className="flex-row items-center gap-2">
              <Ionicons color={tintColor} name="person-circle-outline" size={22} />
              <Card.Title className="flex-1 text-xl font-bold">Your brief</Card.Title>
              <Ionicons color={tintColor} name="chevron-forward" size={18} />
            </View>
            <Card.Description className="leading-relaxed">
              Start setup again: what you watch, tokens, skills, where you are, SDKs. Your answers are kept.
            </Card.Description>
          </Card>
        </Pressable>
        <SettingsUiAlerts />
        <Link asChild href="/settings/cluster">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="server-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">Cluster</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">RPC and wallet authorization target.</Card.Description>
            </Card>
          </Pressable>
        </Link>
        <Link asChild href="/settings/push-test">
          <Pressable accessibilityRole="button">
            <Card className="gap-2 p-5">
              <View className="flex-row items-center gap-2">
                <Ionicons color={tintColor} name="notifications-outline" size={22} />
                <Card.Title className="flex-1 text-xl font-bold">Notification test</Card.Title>
                <Ionicons color={tintColor} name="chevron-forward" size={18} />
              </View>
              <Card.Description className="leading-relaxed">
                For developers: gets this phone&apos;s push token and shows the last alert tapped.
              </Card.Description>
            </Card>
          </Pressable>
        </Link>
        <ShellUiThemeSwitcher />
      </View>
      <View className="gap-1 py-3">
        <CoinGeckoCredit className="w-full text-center text-muted" />
        <Text className="w-full text-center text-muted">Opportunities from Superteam Earn, SDK releases from npm</Text>
        <Text className="w-full text-center text-muted">{`${appName} v${appVersion}`}</Text>
      </View>
    </ShellUiPage>
  )
}
