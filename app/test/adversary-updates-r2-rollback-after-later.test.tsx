/// <reference types="jest" />
// Adversary, updates round 2. The REAL expo-updates JS (useUpdates and its state reducer); only the native module
// under it is replaced, and its state events are the contexts the Android state machine produces.
// Provenance: expo-updates 58.0.24, android/.../statemachine/UpdatesStateMachine.kt reduceContext: CheckCompleteWithUpdate
// and DownloadCompleteWithUpdate (lines 227-275) keep downloadedManifest; CheckCompleteWithRollback and
// DownloadCompleteWithRollback never clear it (a rollback leaves the earlier downloadedManifest in the context).
// Spec: "Later" hides the card for that version; "a newer version downloaded later shows the card again"; a roll back
// published to pull a bad update reaches the phone the same way. A roll back downloaded after the person pressed
// Later on an update is a different version waiting for the next start, so the card must offer it.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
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
    initialContext: {
      downloadProgress: 0,
      isChecking: false,
      isDownloading: false,
      isRestarting: false,
      isStartupProcedureRunning: false,
      isUpdateAvailable: false,
      isUpdatePending: false,
      restartCount: 0,
      sequenceNumber: 0,
    },
    isEnabled: true,
    isEmbeddedLaunch: false,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false, // a release build (Codex updates r1, 9)
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { emitTestStateChangeEvent } = require('expo-updates/build/UpdatesEmitter')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')
const F = require('./fixtures/update-fetch')
beforeEach(() => F.installForeground())
afterEach(() => jest.restoreAllMocks())

const base = {
  downloadProgress: 1,
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  isStartupProcedureRunning: false,
  restartCount: 0,
}
const u1 = JSON.stringify({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', createdAt: '2026-12-18T10:00:00.000Z' })
const emit = async (context: Record<string, unknown>) => {
  await act(async () => {
    emitTestStateChangeEvent({ context, type: 'test' })
  })
}

test('a roll back downloaded after Later on an update shows the card again', async () => {
  await render(<ShellUiUpdateBanner />)
  // U1 downloaded.
  await emit({
    ...base,
    downloadedManifestString: u1,
    isUpdateAvailable: true,
    isUpdatePending: true,
    latestManifestString: u1,
    sequenceNumber: 1,
  })
  expect(screen.getByText('A new version of Sol Brief is ready')).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
  // A roll back directive is published, found by the app's next foreground check, and downloaded by its fetch: the
  // state machine keeps U1 in downloadedManifest and sets rollback.
  const ev = (c: Record<string, unknown>) => () => emitTestStateChangeEvent({ context: c, type: 'test' })
  await F.foregroundCheck(
    {
      answer: F.FOUND_ROLLBACK,
      events: [
        ev({
          ...base,
          downloadedManifestString: u1,
          isUpdateAvailable: true,
          isUpdatePending: true,
          rollback: { commitTime: '2026-12-18T12:00:00.000Z' },
          sequenceNumber: 2,
        }),
      ],
    },
    {
      answer: F.STORED_ROLLBACK,
      // Download: the state machine sets isDownloading before DownloadCompleteWithRollback (this step was missing from
      // the original fixture; adversary r4 showed a roll back only found is not downloaded).
      events: [
        ev({
          ...base,
          downloadedManifestString: u1,
          isDownloading: true,
          isUpdateAvailable: true,
          isUpdatePending: true,
          rollback: { commitTime: '2026-12-18T12:00:00.000Z' },
          sequenceNumber: 2.5,
        }),
        ev({
          ...base,
          downloadedManifestString: u1,
          isUpdateAvailable: true,
          isUpdatePending: true,
          rollback: { commitTime: '2026-12-18T12:00:00.000Z' },
          sequenceNumber: 3,
        }),
      ],
    },
  )
  expect(screen.getByText('A new version of Sol Brief is ready')).toBeTruthy()
})
