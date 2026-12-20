/// <reference types="jest" />
// Adversary, updates round 11. Spec: "Nothing runs where updates are off (development, Expo Go); no error or crash
// there." The `development` EAS profile is a development client (eas.json, developmentClient true) and the app lists
// expo-dev-client as a plugin. In a development client the native controller is UpdatesDevLauncherController, whose
// constants say isEnabled = true (with shouldDeferToNativeForAPIMethodAvailabilityInDevelopment = true), while every
// update call throws NotAvailableInDevClientException ("not supported in development builds"). use-app-update.ts gates
// everything on Updates.isEnabled alone ("Off in development and in Expo Go, where every call rejects"), so in a
// development build it still subscribes to AppState and, 30 minutes after mount, asks the (unsupported) update API on
// every return to the front. In development nothing should run.
// Provenance: expo-updates 58.0.24, android/src/main/java/expo/modules/updates/UpdatesDevLauncherController.kt
// getConstantsForModule (lines 349-366: isEnabled = true, shouldDeferToNativeForAPIMethodAvailabilityInDevelopment =
// true, initialContext = UpdatesStateContext()) and checkForUpdate / fetchUpdate (lines 372-378: throw
// NotAvailableInDevClientException). The JS side is the real expo-updates (jest runs with __DEV__ true, as a development
// client loading from Metro does); only the native module under it is replaced with those constants.
import { act, render, screen } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'

const mockNative = {
  check: jest.fn(async () => {
    throw new Error('Updates.checkForUpdateAsync() is not supported in development builds.')
  }),
  fetch: jest.fn(async () => {
    throw new Error('Updates.fetchUpdateAsync() is not supported in development builds.')
  }),
}
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: {
    addListener: () => ({ remove: () => {} }),
    checkAutomatically: 'ALWAYS',
    checkForUpdateAsync: () => mockNative.check(),
    fetchUpdateAsync: () => mockNative.fetch(),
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
    isEmbeddedLaunch: false,
    isEnabled: true,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: true,
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { CHECK_EVERY_MS } = require('@/features/shell/data-access/use-app-update')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

let onChange: ((s: AppStateStatus) => void) | null
let now: number
beforeEach(() => {
  mockNative.check.mockClear()
  mockNative.fetch.mockClear()
  onChange = null
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    onChange = h as (s: AppStateStatus) => void
    return { remove: () => (onChange = null) } as ReturnType<typeof AppState.addEventListener>
  })
  now = Date.parse('2026-12-19T00:00:00Z')
  jest.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => jest.restoreAllMocks())

test('in a development client (updates API unsupported) coming back to the front asks no update server', async () => {
  expect(__DEV__).toBe(true)
  await render(<ShellUiUpdateBanner />)
  now += CHECK_EVERY_MS + 1
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
  expect(mockNative.check).not.toHaveBeenCalled()
  expect(mockNative.fetch).not.toHaveBeenCalled()
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
})
