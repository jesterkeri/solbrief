import * as Clipboard from 'expo-clipboard'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Text } from 'react-native'

import { useLastTap } from '@/features/brief/push/last-tap'
import { registerForPushNotifications, type PushRegistration } from '@/features/brief/push/push-notifications'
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
      <Card className="gap-4 p-5">
        <Card.Title className="text-xl font-bold">Notification test</Card.Title>
        <Card.Description className="leading-relaxed">
          Turn on notifications and copy this phone&apos;s push token.
        </Card.Description>
        <Button
          isDisabled={busy}
          onPress={async () => {
            setBusy(true)
            try {
              setCopy(null)
              setRegistration(await registerForPushNotifications())
            } finally {
              setBusy(false)
            }
          }}
          variant="outline"
        >
          {busy ? 'Working...' : 'Turn on notifications'}
        </Button>
        {registration?.status === 'granted' ? (
          <>
            <Text selectable className="font-mono text-sm text-neutral-700 dark:text-neutral-300">
              {registration.token}
            </Text>
            <Button
              onPress={() =>
                Clipboard.setStringAsync(registration.token).then(
                  () => setCopy({ ok: true }),
                  (error: unknown) => setCopy({ message: String(error), ok: false }),
                )
              }
              variant="secondary"
            >
              {copy?.ok ? 'Copied' : 'Copy token'}
            </Button>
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
      </Card>
      <Card className="gap-2 p-5">
        <Card.Title className="text-lg font-bold">Last notification tap</Card.Title>
        {lastTap ? (
          <Text selectable className="font-mono text-xs leading-5 text-neutral-700 dark:text-neutral-300">
            {[
              `result: ${lastTap.result}`,
              `event id: ${lastTap.eventId} (from ${lastTap.source})`,
              `action: ${lastTap.action}`,
              `data keys: ${lastTap.contentKeys.join(', ') || 'none'}`,
              `android data keys: ${lastTap.remoteKeys.join(', ') || 'none'}`,
              `at: ${lastTap.at}`,
            ].join('\n')}
          </Text>
        ) : (
          <Card.Description>No notification tapped since the app started.</Card.Description>
        )}
      </Card>
    </ShellUiPage>
  )
}
