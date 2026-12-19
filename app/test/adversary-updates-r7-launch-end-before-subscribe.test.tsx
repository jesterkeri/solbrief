/// <reference types="jest" />
// Adversary, updates round 7. The launch's own check found a roll back, and the launch ends (EndStartup) after the
// banner has rendered but before its effects subscribe to expo-updates. React commits, then flushes passive effects in a
// later task, so a native state event can land in that gap (the layout mounts a whole tab tree in the same commit).
// The REAL expo-updates JS (useUpdates and its emitter) over a replaced native module. Provenance: expo-updates 58.0.24,
// android/.../loader/LoaderTask.kt launchRemoteUpdateInBackground (the roll back directive reports
// onRemoteCheckForUpdateFinished(RollBackToEmbedded) and starts no download) and procedures/StartupProcedure.kt
// onFinishedAllLoading (EndStartup). The context shapes are the ones adversary-updates-r6-launch-rollback feeds.
// Spec: "A roll back published to pull a bad update reaches the phone the same way" and "Once a new version has
// downloaded, a card above the tab bar says so and offers Restart now". The roll back is stored for the next start
// whichever side of the subscribe the launch ended on, so the card must show either way.
import { act, render, screen } from '@testing-library/react-native'
import { useLayoutEffect } from 'react'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: {
    // The app's own foreground check and fetch (Codex updates r1, 1 to 3: only their answers say what was stored).
    checkForUpdateAsync: () => require('./fixtures/update-fetch').native.check(),
    fetchUpdateAsync: () => require('./fixtures/update-fetch').native.fetch(),
    addListener: () => ({ remove: () => {} }),
    checkAutomatically: 'ALWAYS',
    // Mid launch: StartStartup, Check and CheckCompleteWithRollback have happened, EndStartup has not.
    initialContext: {
      downloadProgress: 0,
      isChecking: false,
      isDownloading: false,
      isRestarting: false,
      isStartupProcedureRunning: true,
      isUpdateAvailable: true,
      isUpdatePending: false,
      restartCount: 0,
      rollback: { commitTime: '2026-12-19T09:00:00Z' },
      sequenceNumber: 3,
    },
    isEmbeddedLaunch: false,
    isEnabled: true,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false, // a release build (Codex updates r1, 9)
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { emitTestStateChangeEvent } = require('expo-updates/build/UpdatesEmitter')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')
const F = require('./fixtures/update-fetch')
beforeEach(() => F.installForeground())
afterEach(() => jest.restoreAllMocks())
// The server still answers with the roll back while the update it pulls is running (CheckForUpdateProcedure compares
// the directive with the launched update), so the app's own check finds it and its fetch says it is stored.
beforeEach(() => {
  F.native.check = async () => F.FOUND_ROLLBACK
  F.native.fetch = async () => F.STORED_ROLLBACK
})

// A native event delivered after the commit and before the passive effects (the banner's subscriptions) are flushed.
function EventInTheGap() {
  useLayoutEffect(() => {
    emitTestStateChangeEvent({
      context: {
        downloadProgress: 0,
        isChecking: false,
        isDownloading: false,
        isRestarting: false,
        isStartupProcedureRunning: false,
        isUpdateAvailable: true,
        isUpdatePending: false,
        restartCount: 0,
        rollback: { commitTime: '2026-12-19T09:00:00Z' },
        sequenceNumber: 4,
      },
      type: 'test',
    })
  }, [])
  return null
}

test('a launch that ends between the banner rendering and subscribing still offers the roll back it found', async () => {
  await render(
    <>
      <ShellUiUpdateBanner />
      <EventInTheGap />
    </>,
  )
  // The app's own check and fetch answer (Codex updates r1, 3: only the fetch says the roll back was stored).
  await act(async () => {})
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeTruthy()
})
