/// <reference types="jest" />
// Adversary, updates round 17. Spec (brief "SPEC", in-app updates): the app checks "whenever it comes back to the
// front, at most once every 30 minutes"; a failed check or download "is quiet and retried later; it never ... silences
// later checks; the one exception is a check still unanswered after 2 minutes".
// The REAL expo-updates JS over a replaced native module, as in codex-updates-r2.test.tsx.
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
// How long the old give-up timer waited; the hook now waits for the call itself (adversary updates r17).
const GIVE_UP_MS = 2 * 60_000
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
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('a launch roll back whose confirmation keeps failing is not asked about on every return, only at the next one', async () => {
  await render(<ShellUiUpdateBanner />)
  const check = jest.fn(async () => {
    throw new Error('Network request failed')
  })
  F.native.check = check
  // The launch's check found a roll back; the app's confirmation is the first call (offline).
  await emit({
    isStartupProcedureRunning: false,
    isUpdateAvailable: true,
    rollback: { commitTime: '2026-12-18T12:00:00.000Z' },
  })
  await act(async () => {})
  expect(check).toHaveBeenCalledTimes(1)
  // The next return to the front (a minute on) asks again, as the spec says. Still offline.
  await F.returnSoon()
  expect(check).toHaveBeenCalledTimes(2)
  // Another return a minute later: no check is due, and the spec allows one at most every 30 minutes.
  await F.returnSoon()
  expect(check).toHaveBeenCalledTimes(2)
})

// slow = how long the download takes before it succeeds.
const slowDownload = async (slow: number) => {
  jest.useFakeTimers({ doNotFake: ['Date', 'performance', 'nextTick', 'queueMicrotask', 'setImmediate'] })
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  // The check answers at once; the download takes 3 minutes on a poor connection, then succeeds.
  const manifest = { createdAt: '2026-12-18T10:00:00.000Z', id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }
  let finish: () => void = () => {}
  F.native.check = async () => F.foundUpdate(manifest)
  const fetching = jest.fn(() => new Promise((resolve) => (finish = () => resolve(F.storedUpdate(manifest)))))
  F.native.fetch = fetching
  await F.returnToFront()
  expect(fetching).toHaveBeenCalledTimes(1)
  await act(async () => {
    jest.advanceTimersByTime(slow)
  })
  await act(async () => {
    finish()
  })
  await act(async () => {})
  // Half an hour later the app returns to the front: a check is due, and nothing has failed.
  const later = jest.fn(async () => F.FOUND_NOTHING)
  F.native.check = later
  await F.returnToFront()
  return later
}

test('control: a download that answers within 2 minutes leaves the next check due', async () => {
  expect(await slowDownload(GIVE_UP_MS - 10_000)).toHaveBeenCalledTimes(1)
})

test('a download that is slow but answers does not silence the checks of the rest of the session', async () => {
  expect(await slowDownload(GIVE_UP_MS + 60_000)).toHaveBeenCalledTimes(1)
})
