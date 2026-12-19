/// <reference types="jest" />
// Adversary, updates round 3. Same harness as adversary-updates-r2-rollback-after-later.test.tsx: the REAL expo-updates
// JS (useUpdates and its state reducer) over a replaced native module, fed the contexts the Android state machine makes.
// Provenance: expo-updates 58.0.24, android/.../statemachine/UpdatesStateMachine.kt reduceContext (lines 192-275):
// CheckCompleteUnavailable clears latestManifest and rollback but leaves isUpdatePending; CheckCompleteWithRollback
// sets rollback and leaves downloadedManifest and isUpdatePending as they were; DownloadCompleteWithRollback sets
// isUpdatePending true and never sets downloadedManifest.
// Spec: "Later" hides the card for that version; the card shows once a new version has DOWNLOADED.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockNative = { isEmbeddedLaunch: false }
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
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: true,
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

beforeEach(() => {
  mockNative.isEmbeddedLaunch = false
})

test('Later on a downloaded roll back stays hidden when a later check finds nothing', async () => {
  // Running U1 (an earlier update, applied at a start), so the context has no downloadedManifest of its own.
  await render(<ShellUiUpdateBanner />)
  await emit({ isUpdateAvailable: true, rollback })
  await emit({ isUpdateAvailable: true, isUpdatePending: true, rollback })
  expect(card()).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  expect(card()).toBeNull()
  // The next check (30 minutes on): the server no longer answers with the directive. CheckCompleteUnavailable clears
  // rollback and latestManifest; isUpdatePending stays true because the roll back is still waiting for the next start.
  await emit({ isUpdateAvailable: false, isUpdatePending: true })
  expect(card()).toBeNull()
})
