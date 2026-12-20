/// <reference types="jest" />
// The launch's own check can find a roll back before the layout mounts and subscribes. expo-updates has already stored
// it for the next start (no download), so the card must offer it from the context the hook starts with. A restart
// clears that context, and every later check runs from the hook after mount, so a roll back in it at mount, with the
// launch over, can only be the launch's. Companion to adversary-updates-r6-launch-rollback.
import { act, render, screen } from '@testing-library/react-native'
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
      isUpdateAvailable: true,
      isUpdatePending: false,
      restartCount: 0,
      rollback: { commitTime: '2026-12-19T09:00:00Z' },
      sequenceNumber: 4,
    },
    isEmbeddedLaunch: false,
    isEnabled: true,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false, // a release build (Codex updates r1, 9)
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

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
const card = () => screen.queryByText('A new version of Sol Brief is ready')

test('a roll back the launch found before mount is offered with Restart now', async () => {
  await render(<ShellUiUpdateBanner />)
  // The app's own check and fetch answer (Codex updates r1, 3: only the fetch says the roll back was stored).
  await act(async () => {})
  expect(card()).toBeTruthy()
})
