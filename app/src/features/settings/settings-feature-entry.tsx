import Constants from 'expo-constants'
import { Link, router } from 'expo-router'
import { Pressable, View } from 'react-native'

import { $profile, $replay, saveProfile } from '@/features/brief/data/profile-store'
import { Box, Heading, Row, Screen, Section, T, usePalette } from '@/features/brief/ui/brief-ui'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'
import { SettingsUiAlerts } from '@/features/settings/settings-ui-alerts'
import { ShellUiThemeSwitcher } from '@/features/shell/ui/shell-ui-theme-switcher'

const PANEL = { gap: 0, paddingHorizontal: 14, paddingVertical: 2 }

export function SettingsFeatureEntry() {
  const c = usePalette()
  const appName = Constants.expoConfig?.name ?? 'App'
  // From the app config, not package.json: importing package.json shipped all of it in the bundle.
  const appVersion = Constants.expoConfig?.version ?? 'unknown'

  return (
    <Screen>
      <Heading dim="Settings" title="Your setup." />
      <Section title="For judges">
        <Box style={PANEL}>
          <Link asChild href="/settings/replay">
            <Pressable accessibilityRole="button">
              <Row icon="play" last sub="Replay the 11 Dec batch on a fixed clock." title="Demo replay" />
            </Pressable>
          </Link>
        </Box>
      </Section>
      <Section title="Notifications">
        <SettingsUiAlerts />
      </Section>
      <Section title="Your brief">
        <Box style={PANEL}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              $replay.set(null)
              saveProfile({ ...$profile.get(), done: false })
              router.navigate('/')
            }}
          >
            <Row
              icon="person"
              last
              sub="What you watch, tokens, skills, where you are, SDKs. Your answers are kept."
              title="Start setup again"
            />
          </Pressable>
        </Box>
      </Section>
      <Section title="Look">
        <ShellUiThemeSwitcher />
      </Section>
      <Section title="For developers">
        <Box style={PANEL}>
          <Link asChild href="/settings/cluster">
            <Pressable accessibilityRole="button">
              <Row icon="server" sub="RPC and wallet authorization target." title="Cluster" />
            </Pressable>
          </Link>
          <Link asChild href="/settings/push-test">
            <Pressable accessibilityRole="button">
              <Row
                icon="bell"
                last
                sub="Gets this phone's push token and shows the last alert tapped."
                title="Notification test"
              />
            </Pressable>
          </Link>
        </Box>
      </Section>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
        <T color={c.ink3} lh={18} size={13} style={{ textAlign: 'center' }}>
          Opportunities from Superteam Earn, SDK releases from npm
        </T>
        <T color={c.ink3} size={13}>{`${appName} v${appVersion}`}</T>
      </View>
    </Screen>
  )
}
