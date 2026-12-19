/// <reference types="jest" />
// Adversary, updates round 6. The REAL expo-updates JS (useUpdates and its reducer) over a replaced native module,
// fed the state events the Android launch procedure makes when the update server answers the launch's own check with a
// roll back to the embedded build. Provenance: expo-updates 58.0.24, android/.../loader/LoaderTask.kt
// launchRemoteUpdateInBackground (lines 341-344: the directive reports onRemoteCheckForUpdateFinished(RollBackToEmbedded)
// and does NOT call onRemoteUpdateLoadStarted; lines 384-392: processSuccessLoaderResult writes the new embedded commit
// time into the database, which is what makes the next start launch the embedded build; lines 404-409: availableUpdate is
// null, so onRemoteUpdateFinished(NO_UPDATE_AVAILABLE)), procedures/StartupProcedure.kt (lines 108-117: Check then
// CheckCompleteWithRollback; lines 194-201: NO_UPDATE_AVAILABLE emits DownloadCompleteUnavailable only in state
// Downloading, and the machine is Idle here) and statemachine/UpdatesStateMachine.kt reduceContext (CheckCompleteWithRollback
// sets rollback and isUpdateAvailable, not isUpdatePending).
// Spec: "A roll back published to pull a bad update reaches the phone the same way" (as an update) and "Once a new
// version has downloaded, a card above the tab bar says so and offers Restart now". After the launch has found and
// stored the roll back, the next start applies it and Restart now would too, yet no card is offered: the phone keeps
// running the bad update (it was launched from the cache before the check) with nothing on screen, until the next cold
// start or a return to the front 30 minutes after the launch.
import { act, render, screen } from '@testing-library/react-native'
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
      isStartupProcedureRunning: true,
      isUpdateAvailable: false,
      isUpdatePending: false,
      restartCount: 0,
      sequenceNumber: 0,
    },
    // Launched from the cache: a downloaded update, not the build's own code.
    isEmbeddedLaunch: false,
    isEnabled: true,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: true,
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { emitTestStateChangeEvent } = require('expo-updates/build/UpdatesEmitter')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

const base = {
  downloadProgress: 0,
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  isUpdateAvailable: false,
  isUpdatePending: false,
  restartCount: 0,
}
let seq = 0
const emit = async (c: Record<string, unknown>) => {
  await act(async () => {
    emitTestStateChangeEvent({ context: { ...base, sequenceNumber: ++seq, ...c }, type: 'test' })
  })
}
const card = () => screen.queryByText('A new version of Sol Brief is ready')

test('a roll back found and stored by the launch check is offered with Restart now', async () => {
  await render(<ShellUiUpdateBanner />)
  // StartStartup, Check, CheckCompleteWithRollback. No Download event follows, and EndStartup ends the launch.
  await emit({ isStartupProcedureRunning: true })
  await emit({ isChecking: true, isStartupProcedureRunning: true })
  await emit({
    isStartupProcedureRunning: true,
    isUpdateAvailable: true,
    rollback: { commitTime: '2026-12-19T09:00:00Z' },
  })
  await emit({
    isStartupProcedureRunning: false,
    isUpdateAvailable: true,
    rollback: { commitTime: '2026-12-19T09:00:00Z' },
  })
  expect(card()).toBeTruthy()
})
