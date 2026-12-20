/// <reference types="jest" />
// Adversary, updates round 3. Same harness as adversary-updates-r2-rollback-after-later.test.tsx: the REAL expo-updates
// JS (useUpdates and its state reducer) over a replaced native module, fed the contexts the Android state machine makes.
// Provenance: expo-updates 58.0.24, android/.../statemachine/UpdatesStateMachine.kt reduceContext (lines 192-275):
// CheckCompleteUnavailable clears latestManifest and rollback but leaves isUpdatePending; CheckCompleteWithRollback
// sets rollback and leaves downloadedManifest and isUpdatePending as they were; DownloadCompleteWithRollback sets
// isUpdatePending true and never sets downloadedManifest.
// Spec: "Later" hides the card for that version; the card shows once a new version has DOWNLOADED.
import { act, fireEvent, render, screen } from '@testing-library/react-native'

// expo-updates reads isEmbeddedLaunch once, when its module loads (it is fixed for a launch), so this file starts with
// it true rather than flipping it after the import (moved here from adversary-updates-r3-rollback.test.tsx).
const mockNative = { isEmbeddedLaunch: true }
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
    get isEmbeddedLaunch() {
      return mockNative.isEmbeddedLaunch
    },
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false, // a release build (Codex updates r1, 9)
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { emitTestStateChangeEvent } = require('expo-updates/build/UpdatesEmitter')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

const base = {
  downloadProgress: 1,
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  isStartupProcedureRunning: false,
  restartCount: 0,
}
const rollback = { commitTime: '2026-12-18T12:00:00.000Z' }
let seq = 0
const emit = async (context: Record<string, unknown>) => {
  await act(async () => {
    emitTestStateChangeEvent({ context: { ...base, sequenceNumber: ++seq, ...context }, type: 'test' })
  })
}
const card = () => screen.queryByText('A new version of Sol Brief is ready')

test('a roll back to the build the phone already runs is not a new version', async () => {
  await render(<ShellUiUpdateBanner />)
  await emit({ isUpdateAvailable: true, rollback })
  await emit({ isUpdateAvailable: true, isUpdatePending: true, rollback })
  expect(card()).toBeNull()
})
