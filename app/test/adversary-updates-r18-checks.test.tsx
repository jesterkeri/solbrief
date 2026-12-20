/// <reference types="jest" />
// Adversary, updates round 18 (second pass). Spec (the brief, in-app updates): the app checks "whenever it comes back to
// the front, at most once every 30 minutes"; only "a roll back stored at launch whose confirmation failed is asked
// about once more, at the next return to the front; after that the 30 minutes apply".
// A roll back first seen by the app's OWN foreground check (not at launch) whose download fails is an ordinary failed
// download: it is retried later, at the next due check, not at the next return to the front.
// The second test: "no new check is sent while one is still out (Android would queue it behind)": the launch is a check and
// a download that holds native's queue until it ends (StartupProcedure.kt: EndStartup, then onComplete).
// The REAL expo-updates JS over a replaced native module, as in adversary-updates-r17-checks.test.tsx.
import { act, render } from '@testing-library/react-native'
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: {
    addListener: () => ({ remove: () => {} }),
    checkAutomatically: 'ALWAYS',
    checkForUpdateAsync: () => require('./fixtures/update-fetch').native.check(),
    fetchUpdateAsync: () => require('./fixtures/update-fetch').native.fetch(),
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
    isEmbeddedLaunch: false,
    isEnabled: true,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false,
    updateId: 'CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC',
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { emitTestStateChangeEvent } = require('expo-updates/build/UpdatesEmitter')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')
const F = require('./fixtures/update-fetch')

const base = {
  downloadProgress: 1,
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  isStartupProcedureRunning: false,
  isUpdateAvailable: false,
  isUpdatePending: false,
  restartCount: 0,
}
let seq = 0
const emit = async (c: Record<string, unknown>) => {
  await act(async () => emitTestStateChangeEvent({ context: { ...base, sequenceNumber: ++seq, ...c }, type: 'test' }))
}

beforeEach(() => {
  F.installForeground()
})
afterEach(() => {
  jest.restoreAllMocks()
})

test('a roll back found by the foreground check whose download fails is retried at the next due check, not at the next return', async () => {
  await render(<ShellUiUpdateBanner />)
  // The launch found nothing: it is over, and the phone runs an update (not the build's own version).
  await emit({ isStartupProcedureRunning: false })
  let checks = 0
  // Native tells JS about the roll back it found while the check is still answering, as the state machine does.
  await F.foregroundCheck(
    {
      answer: F.FOUND_ROLLBACK,
      events: [
        () => {
          checks++
          emitTestStateChangeEvent({
            context: {
              ...base,
              isUpdateAvailable: true,
              rollback: { commitTime: '2026-12-19T09:00:00.000Z' },
              sequenceNumber: ++seq,
            },
            type: 'test',
          })
        },
      ],
    },
    { error: new Error('Network request failed') },
  )
  expect(checks).toBe(1)
  // One minute on the app returns to the front again. The last check was one minute ago: none is due. (Every check
  // runs the events above, so `checks` counts the checks sent.)
  await F.returnSoon()
  expect(checks).toBe(1)
})

test('no check is sent while the launch download is still out, since Android would queue it behind', async () => {
  await render(<ShellUiUpdateBanner />)
  // The launch's own download (expo-updates checks and downloads at launch) has not answered yet: native says so.
  await emit({ isDownloading: true, isStartupProcedureRunning: true })
  const check = jest.fn(async () => F.FOUND_NOTHING)
  F.native.check = check
  await F.returnToFront()
  expect(check).not.toHaveBeenCalled()
})
