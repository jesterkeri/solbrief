import { useState } from 'react'
import { Text, View } from 'react-native'

import { useProfile } from '@/features/brief/data/profile-store'
import { declineAlerts, removalPending, turnOffAlerts, turnOnAlerts, useAlerts } from '@/features/brief/push/alerts'
import { Body, Box, MainButton, Notice, usePalette } from '@/features/brief/ui/brief-ui'

// Shown once on the user's own brief, after setup: the moment they can see what an alert would carry.
export function AlertsOffer() {
  const c = usePalette()
  const profile = useProfile()
  const alerts = useAlerts()
  const { asked, on, unread } = alerts
  const [busy, setBusy] = useState(false)
  // The turn on failed and the server may have kept this phone anyway.
  const pending = !busy && removalPending(alerts)
  const [problem, setProblem] = useState<string | null>(null)
  if (asked || on || unread) return null
  return (
    <Box>
      <Text style={{ color: c.ink, fontSize: 19, fontWeight: '900' }}>Get an alert when yours lands</Text>
      <Body>
        Only the one that matters most to you, at most one every 30 minutes, and none when nothing does. Your answers,
        not your name, are kept on our server until you turn alerts off in Settings.
      </Body>
      {problem ? (
        <Notice body={problem} title={pending ? 'Alerts are not set up' : 'Alerts are not on'} tone="bad" />
      ) : null}
      {pending ? (
        <Body>
          Our server may still have this phone, so an alert could come. We remove it the next time you open the app, or
          you can do it now in Settings.
        </Body>
      ) : null}
      <View style={{ gap: 10 }}>
        <MainButton
          busy={busy}
          label="Turn on alerts"
          onPress={async () => {
            setBusy(true)
            setProblem(null)
            try {
              setProblem(await turnOnAlerts(profile))
            } finally {
              setBusy(false)
            }
          }}
        />
        <MainButton
          disabled={busy}
          kind="quiet"
          label="Not now"
          onPress={() => {
            declineAlerts()
            if (pending) void turnOffAlerts()
          }}
        />
      </View>
    </Box>
  )
}
