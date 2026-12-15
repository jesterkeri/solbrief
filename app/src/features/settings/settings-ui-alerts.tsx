import { useState } from 'react'
import { Pressable, View } from 'react-native'

import { useProfile } from '@/features/brief/data/profile-store'
import {
  readAlertsAgain,
  removalPending,
  syncAlerts,
  turnOffAlerts,
  turnOnAlerts,
  useAlerts,
} from '@/features/brief/push/alerts'
import { Box, Row, SwitchLook, T, usePalette } from '@/features/brief/ui/brief-ui'

export function SettingsUiAlerts() {
  const c = usePalette()
  const profile = useProfile()
  const alerts = useAlerts()
  const { damaged, on, problem, unread } = alerts
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  // Nothing to rank for before setup is finished; alerts already on can always be turned off.
  // Not confirmed off by the server: never shown as Off, and the switch tries the removal again.
  const pending = removalPending(alerts)
  const locked = !on && !pending && !unread && !profile.done

  async function run(job: () => Promise<string | null | void>) {
    setBusy(true)
    setFailed(null)
    try {
      setFailed((await job()) ?? null)
    } finally {
      setBusy(false)
    }
  }

  const trouble = failed ?? (on || pending ? problem : null)
  return (
    <Box style={{ gap: 8, paddingHorizontal: 14, paddingVertical: 4 }}>
      <Pressable
        accessibilityLabel="Alerts"
        accessibilityRole="switch"
        accessibilityState={{ busy, checked: unread ? undefined : on || pending, disabled: busy || locked }}
        disabled={busy || locked}
        onPress={() => void run(unread ? readAlertsAgain : on || pending ? turnOffAlerts : () => turnOnAlerts(profile))}
      >
        <Row
          icon="bell"
          last
          right={
            <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
              <T color={c.ink2} f="semi" size={14}>
                {busy ? 'Working...' : unread ? 'Not known' : pending ? 'Not off yet' : on ? 'On' : 'Off'}
              </T>
              <SwitchLook on={on || pending} />
            </View>
          }
          title="Alerts"
        />
        <T color={c.ink2} lh={20} size={14} style={{ paddingBottom: 12 }}>
          {damaged
            ? 'The alert setting saved on this phone is damaged, so alerts may be on or off. Tap to turn them off and start again.'
            : unread
              ? 'This phone could not read whether alerts are on. Tap to try again.'
              : locked
                ? 'Finish setup on the Brief tab first, so there is something to alert you about.'
                : pending
                  ? 'Our server has not confirmed that it removed this phone, so an alert could still come. We try again each time you open the app. Tap to try now.'
                  : on
                    ? 'You get the one that matters most, at most one every 30 minutes. Tap to turn off and delete your answers from our server; an alert already on its way can still arrive.'
                    : 'Tap to get the one that matters most, at most one every 30 minutes. Your answers, not your name, are kept on our server until you turn this off.'}
        </T>
      </Pressable>
      {trouble ? (
        <View style={{ paddingBottom: 12 }}>
          <T accessibilityRole="alert" color={c.bad} lh={20} size={14}>
            {trouble}
          </T>
        </View>
      ) : null}
      {on && problem && !pending && !busy ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void run(syncAlerts)}>
          <T color={c.primary} f="button" size={15} style={{ paddingBottom: 14 }}>
            Try again
          </T>
        </Pressable>
      ) : null}
    </Box>
  )
}
