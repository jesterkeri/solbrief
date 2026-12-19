/// <reference types="jest" />
// Regression tests for Codex's in-app updates review, round 1 (findings 1, 2, 3, 6, 8 and 9). The REAL expo-updates JS
// (useUpdates and its emitter) over a replaced native module, whose state events are the contexts the Android state
// machine makes (expo-updates 58.0.24, statemachine/UpdatesStateMachine.kt reduceContext). Once the launch is over, the
// only check and fetch are the app's own (test/fixtures/update-fetch.ts).
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockNative = { devClient: false }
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
    get shouldDeferToNativeForAPIMethodAvailabilityInDevelopment() {
      return mockNative.devClient
    },
    // The update this process runs.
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
const m = (id: string, at: string) => ({ createdAt: at, id })
const u1 = m('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-18T10:00:00.000Z')
const u2 = m('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '2026-12-18T11:00:00.000Z')
const running = m('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '2026-12-18T09:00:00.000Z')
const rollback = { commitTime: '2026-12-18T12:00:00.000Z' }
let seq = 0
const ctx = (c: Record<string, unknown>) => {
  const o: Record<string, unknown> = { ...base, sequenceNumber: ++seq, ...c }
  for (const k of ['latestManifest', 'downloadedManifest'])
    if (o[k]) {
      o[`${k}String`] = JSON.stringify(o[k])
      delete o[k]
    }
  return o
}
const ev = (c: Record<string, unknown>) => () => emitTestStateChangeEvent({ context: ctx(c), type: 'test' })
const emit = async (c: Record<string, unknown>) => {
  await act(async () => ev(c)())
}
const card = () => screen.queryByText('A new version of Sol Brief is ready')

beforeEach(() => {
  mockNative.devClient = false
  F.installForeground()
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

// The launch ends with nothing found, then the app's own check downloads U1.
const u1Stored = async () => {
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  await F.foregroundCheck(
    { answer: F.foundUpdate(u1), events: [ev({ isUpdateAvailable: true, latestManifest: u1 })] },
    {
      answer: F.storedUpdate(u1),
      events: [
        ev({ isDownloading: true, isUpdateAvailable: true, latestManifest: u1 }),
        ev({ downloadedManifest: u1, isUpdateAvailable: true, isUpdatePending: true, latestManifest: u1 }),
      ],
    },
  )
  expect(card()).toBeTruthy()
}
const withU1 = { downloadedManifest: u1, isUpdatePending: true }

test('1: a roll back the fetch applied after Later on U1 shows the card, though the check had found U2', async () => {
  await u1Stored()
  await fireEvent.press(screen.getByText('Later'))
  expect(card()).toBeNull()
  // The check finds an ordinary update U2; by the fetch the release has changed to a roll back, which native applies.
  // DownloadCompleteWithRollback sets isUpdatePending and leaves rollback (cleared by the check) and U1 as they were.
  await F.foregroundCheck(
    { answer: F.foundUpdate(u2), events: [ev({ ...withU1, isUpdateAvailable: true, latestManifest: u2 })] },
    {
      answer: F.STORED_ROLLBACK,
      events: [
        ev({ ...withU1, isDownloading: true, isUpdateAvailable: true, latestManifest: u2 }),
        ev({ ...withU1, isUpdateAvailable: true, latestManifest: u2 }),
      ],
    },
  )
  expect(card()).toBeTruthy()
})

test('2: a fetch that applies nothing after a roll back was seen keeps U1 ready', async () => {
  await u1Stored()
  // The check sees a roll back; the fetch gets nothing (DownloadCompleteUnavailable clears isUpdatePending, keeps the
  // check's rollback). U1 is still on disk and still starts next.
  await F.foregroundCheck(
    { answer: F.FOUND_ROLLBACK, events: [ev({ ...withU1, isUpdateAvailable: true, rollback })] },
    {
      answer: F.STORED_NOTHING,
      events: [
        ev({ ...withU1, isDownloading: true, isUpdateAvailable: true, rollback }),
        ev({ downloadedManifest: u1, isUpdateAvailable: true, isUpdatePending: false, rollback }),
      ],
    },
  )
  expect(card()).toBeTruthy()
  // And Later still hides it as U1's card.
  await fireEvent.press(screen.getByText('Later'))
  expect(card()).toBeNull()
})

test('2: a stored roll back keeps its card when a later ordinary fetch is unavailable', async () => {
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  await F.foregroundCheck(
    { answer: F.FOUND_ROLLBACK, events: [ev({ isUpdateAvailable: true, rollback })] },
    { answer: F.STORED_ROLLBACK, events: [ev({ isUpdateAvailable: true, isUpdatePending: true, rollback })] },
  )
  expect(card()).toBeTruthy()
  await F.foregroundCheck(
    { answer: F.foundUpdate(u2), events: [ev({ isUpdateAvailable: true, isUpdatePending: true, latestManifest: u2 })] },
    { answer: F.STORED_NOTHING, events: [ev({ isUpdateAvailable: true, isUpdatePending: false, latestManifest: u2 })] },
  )
  expect(card()).toBeTruthy()
})

test('3: a launch roll back that native failed to store offers no restart', async () => {
  await render(<ShellUiUpdateBanner />)
  // The launch's check reports the roll back; RemoteLoader then fails to store it and the launch ends with the rollback
  // field present and no download error, the same snapshot as a stored one.
  await emit({ isStartupProcedureRunning: true, isUpdateAvailable: true, rollback })
  // The app's own check asks again at once; native's fetch stores nothing this time either.
  const check = jest.fn(async () => F.FOUND_ROLLBACK)
  F.native.check = check
  F.native.fetch = async () => F.STORED_NOTHING
  await emit({ isUpdateAvailable: true, rollback })
  await act(async () => {})
  expect(check).toHaveBeenCalledTimes(1)
  expect(card()).toBeNull()
})

test('8: a startup snapshot naming the running version as pending offers no restart', async () => {
  await render(<ShellUiUpdateBanner />)
  // Native fell back to the version its startup load fetched and launched it; the state still carries that manifest.
  await emit({ downloadedManifest: running, isUpdateAvailable: true, isUpdatePending: true, latestManifest: running })
  expect(card()).toBeNull()
})

test('6: a check that never answers stops only itself, not every later check', async () => {
  jest.useFakeTimers({ doNotFake: ['Date', 'performance', 'nextTick', 'queueMicrotask', 'setImmediate'] })
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  const check = jest.fn(() => new Promise<never>(() => {}))
  F.native.check = check
  await F.returnToFront()
  expect(check).toHaveBeenCalledTimes(1)
  // While it is out, a return does not ask again.
  await F.returnToFront()
  expect(check).toHaveBeenCalledTimes(1)
  // Once it has been out GIVE_UP_MS, it is let go. Overruled by Codex updates r2, 3: native would queue any later call
  // behind the stuck one, so none is sent this session (was: the next due return asks again).
  await act(async () => {
    jest.advanceTimersByTime(GIVE_UP_MS)
  })
  await F.returnToFront()
  expect(check).toHaveBeenCalledTimes(1)
})

test('9: JavaScript bundled for release inside a development client asks no update server', async () => {
  mockNative.devClient = true
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  const check = jest.fn(async () => F.FOUND_NOTHING)
  F.native.check = check
  await F.returnToFront()
  await F.returnToFront()
  expect(check).not.toHaveBeenCalled()
})

test('9: an update API that says it is unavailable here is not asked again this session', async () => {
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  const check = jest.fn(async () => {
    throw Object.assign(new Error('Updates.checkForUpdateAsync() is not supported in development builds.'), {
      code: 'ERR_NOT_AVAILABLE_IN_DEV_CLIENT',
    })
  })
  F.native.check = check
  await F.returnToFront()
  await F.returnToFront()
  expect(check).toHaveBeenCalledTimes(1)
})
