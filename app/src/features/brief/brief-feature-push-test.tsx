import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'

import { useLastTap } from '@/features/brief/push/last-tap'
import { registerForPushNotifications, type PushRegistration } from '@/features/brief/push/push-notifications'
import { Body, Box, MainButton, Section, T } from '@/features/brief/ui/brief-ui'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ToolsUiStatusAlert } from '@/features/tools/ui/tools-ui-status-alert'

// Day 1 check: get this device's push token so a remote push can be sent to it.
export function BriefFeaturePushTest() {
  const [registration, setRegistration] = useState<PushRegistration | null>(null)
  const [busy, setBusy] = useState(false)
  const [copy, setCopy] = useState<{ ok: true } | { ok: false; message: string } | null>(null)
  const lastTap = useLastTap()

  return (
    <ShellUiPage>
      <Box>
        <Body>{"Turn on notifications and copy this phone's push token."}</Body>
        <MainButton
          busy={busy}
          label={busy ? 'Working...' : 'Turn on notifications'}
          onPress={async () => {
            setBusy(true)
            try {
              setCopy(null)
              setRegistration(await registerForPushNotifications())
            } finally {
              setBusy(false)
            }
          }}
        />
        {registration?.status === 'granted' ? (
          <>
            <T lh={20} selectable size={14}>
              {registration.token}
            </T>
            <MainButton
              kind="light"
              label={copy?.ok ? 'Copied' : 'Copy token'}
              onPress={() =>
                Clipboard.setStringAsync(registration.token).then(
                  () => setCopy({ ok: true }),
                  (error: unknown) => setCopy({ message: String(error), ok: false }),
                )
              }
            />
            {copy && !copy.ok ? (
              <ToolsUiStatusAlert
                description={`${copy.message}. Long-press the token above to select it instead.`}
                status="danger"
                title="Could not copy"
              />
            ) : null}
          </>
        ) : null}
        {registration?.status === 'error' ? (
          <ToolsUiStatusAlert description={registration.message} status="danger" title="No push token" />
        ) : null}
      </Box>
      <Section title="Last notification tap">
        <Box>
          {lastTap ? (
            <T lh={20} selectable size={13}>
              {[
                `result: ${lastTap.result}`,
                `event id: ${lastTap.eventId} (from ${lastTap.source})`,
                `action: ${lastTap.action}`,
                `data keys: ${lastTap.contentKeys.join(', ') || 'none'}`,
                `android data keys: ${lastTap.remoteKeys.join(', ') || 'none'}`,
                `at: ${lastTap.at}`,
              ].join('\n')}
            </T>
          ) : (
            <Body>No notification tapped since the app started.</Body>
          )}
        </Box>
      </Section>
    </ShellUiPage>
  )
}
