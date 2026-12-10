import * as Clipboard from 'expo-clipboard'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Text } from 'react-native'

import { registerForPushNotifications, type PushRegistration } from '@/features/brief/push/push-notifications'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ToolsUiStatusAlert } from '@/features/tools/ui/tools-ui-status-alert'

// Day 1 check: get this device's push token so a remote push can be sent to it.
export function BriefFeaturePushTest() {
  const [registration, setRegistration] = useState<PushRegistration | null>(null)
  const [busy, setBusy] = useState(false)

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
                Clipboard.setStringAsync(registration.token).catch((error: unknown) =>
                  setRegistration({ message: `Could not copy the token: ${String(error)}`, status: 'error' }),
                )
              }
              variant="secondary"
            >
              Copy token
            </Button>
          </>
        ) : null}
        {registration?.status === 'error' ? (
          <ToolsUiStatusAlert description={registration.message} status="danger" title="No push token" />
        ) : null}
      </Card>
    </ShellUiPage>
  )
}
