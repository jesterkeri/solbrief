/// <reference types="jest" />
// Adversary, updates round 5. Same harness as adversary-updates-r4-rollback-found.test.tsx: the REAL expo-updates JS
// (useUpdates and its state reducer) over a replaced native module, fed the contexts the Android state machine makes.
// Provenance: expo-updates 58.0.24, android/.../statemachine/UpdatesStateMachine.kt reduceContext (lines 192-275):
// CheckCompleteUnavailable clears latestManifest and rollback and leaves downloadedManifest and isUpdatePending;
// DownloadCompleteWithRollback sets isUpdatePending true and leaves downloadedManifest as it was;
// Download does not clear downloadError.
// Spec: "Once a new version has downloaded, a card ... says so"; "Later (hides the card for that version ...)".
// A roll back that was downloaded and never answered with Later must keep the card, and a roll back downloaded
// right after it was found must show it.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: {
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
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: true,
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { emitTestStateChangeEvent } = require('expo-updates/build/UpdatesEmitter')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

const base = {
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  isStartupProcedureRunning: false,
  restartCount: 0,
}
const u1 = JSON.stringify({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', createdAt: '2026-12-18T10:00:00.000Z' })
const rollback = { commitTime: '2026-12-18T12:00:00.000Z' }
const withU1 = { downloadedManifestString: u1, isUpdatePending: true }
let seq = 0
const context = (c: Record<string, unknown>) => ({ context: { ...base, sequenceNumber: ++seq, ...c }, type: 'test' })
const emit = async (c: Record<string, unknown>) => {
  await act(async () => {
    emitTestStateChangeEvent(context(c))
  })
}
const card = () => screen.queryByText('A new version of Sol Brief is ready')

// U1 downloaded, Later pressed on it.
const laterOnU1 = async () => {
  await emit({
    downloadProgress: 1,
    downloadedManifestString: u1,
    isUpdateAvailable: true,
    isUpdatePending: true,
    latestManifestString: u1,
  })
  expect(card()).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  expect(card()).toBeNull()
}

test('a downloaded roll back nobody answered keeps the card when a later check finds nothing', async () => {
  await render(<ShellUiUpdateBanner />)
  await laterOnU1()
  // Check finds the roll back, fetch downloads it (separate events, as when the download takes a while).
  await emit({ ...withU1, downloadProgress: 1, isUpdateAvailable: true, rollback })
  await emit({ ...withU1, downloadProgress: 0, isDownloading: true, isUpdateAvailable: true, rollback })
  await emit({ ...withU1, downloadProgress: 1, isUpdateAvailable: true, rollback })
  expect(card()).toBeTruthy()
  // The next foreground check: the server still sends the roll back, the selection policy refuses it (already
  // downloaded), so CheckCompleteUnavailable clears latestManifest and rollback. Nobody pressed Later on the roll back.
  await emit({ ...withU1, downloadProgress: 1, isUpdateAvailable: false })
  expect(card()).toBeTruthy()
})

test('a roll back whose download events arrive in one render still shows the card after Later on an update', async () => {
  await render(<ShellUiUpdateBanner />)
  await laterOnU1()
  await emit({ ...withU1, downloadProgress: 1, isUpdateAvailable: true, rollback })
  // Download, then DownloadCompleteWithRollback, handled in the same tick (a roll back has no assets to fetch), so
  // React renders once with the final context.
  await act(async () => {
    emitTestStateChangeEvent(
      context({ ...withU1, downloadProgress: 0, isDownloading: true, isUpdateAvailable: true, rollback }),
    )
    emitTestStateChangeEvent(context({ ...withU1, downloadProgress: 1, isUpdateAvailable: true, rollback }))
  })
  expect(card()).toBeTruthy()
})
