/// <reference types="jest" />
// Adversary, updates round 4. Same harness as adversary-updates-r3-rollback.test.tsx: the REAL expo-updates JS
// (useUpdates and its state reducer) over a replaced native module, fed the contexts the Android state machine makes.
// Provenance: expo-updates 58.0.24, android/.../statemachine/UpdatesStateMachine.kt reduceContext (lines 192-275):
// CheckCompleteWithRollback sets rollback and leaves downloadedManifest and isUpdatePending as they were;
// DownloadCompleteWithRollback is the event that says the roll back is downloaded (isUpdatePending true).
// CheckCompleteUnavailable clears latestManifest and rollback and leaves downloadedManifest and isUpdatePending.
// Spec: "Once a new version has downloaded, a card ... says so"; "Later (hides the card for that version ...; a newer
// version downloaded later shows the card again)". A roll back that is only FOUND (check done, download not done, or
// failed) is not downloaded, so it must not bring the card back for the version Later was pressed on.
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
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  isStartupProcedureRunning: false,
  restartCount: 0,
}
const u1 = JSON.stringify({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', createdAt: '2026-12-18T10:00:00.000Z' })
const rollback = { commitTime: '2026-12-18T12:00:00.000Z' }
let seq = 0
const emit = async (context: Record<string, unknown>) => {
  await act(async () => {
    emitTestStateChangeEvent({ context: { ...base, sequenceNumber: ++seq, ...context }, type: 'test' })
  })
}
const card = () => screen.queryByText('A new version of Sol Brief is ready')

test('a roll back that is found but not downloaded does not bring the card back after Later on an update', async () => {
  await render(<ShellUiUpdateBanner />)
  // U1 downloaded (DownloadCompleteWithUpdate), card shown, Later pressed.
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
  // The next foreground check: Check, then CheckCompleteWithRollback. Nothing of the roll back has downloaded yet, so
  // the only thing waiting for the next start is still U1, which Later was pressed on.
  const withU1 = { downloadedManifestString: u1, isUpdatePending: true }
  const ev = (c: Record<string, unknown>) => () =>
    emitTestStateChangeEvent({ context: { ...base, sequenceNumber: ++seq, ...c }, type: 'test' })
  // fetchUpdateAsync: Download (held here), then DownloadCompleteWithRollback. Only then is the roll back stored.
  const finish = await F.checkThenHold(
    {
      answer: F.FOUND_ROLLBACK,
      events: [
        ev({ ...withU1, downloadProgress: 1, isChecking: true, isUpdateAvailable: true }),
        ev({ ...withU1, downloadProgress: 1, isUpdateAvailable: true, rollback }),
      ],
    },
    [ev({ ...withU1, downloadProgress: 0, isDownloading: true, isUpdateAvailable: true, rollback })],
  )
  expect(card()).toBeNull()
  await finish({
    answer: F.STORED_ROLLBACK,
    events: [ev({ ...withU1, downloadProgress: 1, isUpdateAvailable: true, rollback })],
  })
  expect(card()).toBeTruthy()
})

test('a roll back whose download then fails leaves the card hidden for the version Later was pressed on', async () => {
  await render(<ShellUiUpdateBanner />)
  await emit({
    downloadProgress: 1,
    downloadedManifestString: u1,
    isUpdateAvailable: true,
    isUpdatePending: true,
    latestManifestString: u1,
  })
  await fireEvent.press(screen.getByText('Later'))
  const withU1 = { downloadedManifestString: u1, isUpdatePending: true }
  await emit({ ...withU1, downloadProgress: 1, isUpdateAvailable: true, rollback })
  // DownloadError: isDownloading false, downloadError set, isUpdatePending untouched (UpdatesStateMachine.kt line 268).
  await emit({
    ...withU1,
    downloadError: { message: 'offline' },
    downloadProgress: 0,
    isUpdateAvailable: true,
    rollback,
  })
  expect(card()).toBeNull()
})
