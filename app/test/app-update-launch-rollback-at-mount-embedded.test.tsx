/// <reference types="jest" />
// The launch's own check can find a roll back before the layout mounts and subscribes. expo-updates has already stored
// it for the next start (no download), so the card must offer it (unless the phone already runs the built-in version) from the context the hook starts with. A restart
// clears that context, and every later check runs from the hook after mount, so a roll back in it at mount, with the
// launch over, can only be the launch's. Companion to adversary-updates-r6-launch-rollback.
import { render, screen } from '@testing-library/react-native'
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
      isUpdateAvailable: true,
      isUpdatePending: false,
      restartCount: 0,
      rollback: { commitTime: '2026-12-19T09:00:00Z' },
      sequenceNumber: 4,
    },
    isEmbeddedLaunch: true,
    isEnabled: true,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false, // a release build (Codex updates r1, 9)
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')
const card = () => screen.queryByText('A new version of Sol Brief is ready')

test('a roll back the launch found is not offered when the phone already runs the built-in version', async () => {
  await render(<ShellUiUpdateBanner />)
  expect(card()).toBeNull()
})
