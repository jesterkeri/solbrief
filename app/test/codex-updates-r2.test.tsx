/// <reference types="jest" />
// Regression tests for Codex's in-app updates review, round 2 (findings 1 to 4). The REAL expo-updates JS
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

const { releaseApiUrlProblem } = require('../scripts/release-api-url')
// u6 is published after u5: Android starts the stored version with the latest commit time.
const u5 = m('55555555-5555-4555-8555-555555555555', '2026-12-18T10:00:00.000Z')
const u6 = m('66666666-6666-4666-8666-666666666666', '2026-12-18T11:00:00.000Z')
const u7 = m('77777777-7777-4777-8777-777777777777', '2026-12-18T12:00:00.000Z')
const store = (u: Record<string, unknown>, before: Record<string, unknown> = {}) =>
  F.foregroundCheck(
    { answer: F.foundUpdate(u), events: [ev({ ...before, isUpdateAvailable: true, latestManifest: u })] },
    {
      answer: F.storedUpdate(u),
      events: [ev({ downloadedManifest: u, isUpdateAvailable: true, isUpdatePending: true, latestManifest: u })],
    },
  )

// Codex updates r3, 3 overruled "no card" here: with the same filters Android still starts u6, but the server can change
// its filters between the two downloads so that Android starts u5, and the app cannot read them. So Later hides the
// card until native stores a version it had not stored before, and the card is back.
test('1: a version stored after Later brings the card back, whichever of the two Android starts', async () => {
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  await store(u6)
  expect(card()).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  expect(card()).toBeNull()
  // The channel now serves u5 (published before u6). Native stores it, as it is newer than the running version.
  await store(u5, { downloadedManifest: u6, isUpdatePending: true })
  expect(card()).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  expect(card()).toBeNull()
  // A version published after u6: its card shows.
  await store(u7, { downloadedManifest: u5, isUpdatePending: true })
  expect(card()).toBeTruthy()
})

test('3: a check that never answers stops this session’s checks, since native would queue every later one behind it', async () => {
  jest.useFakeTimers({ doNotFake: ['Date', 'performance', 'nextTick', 'queueMicrotask', 'setImmediate'] })
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  const stuck = jest.fn(() => new Promise<never>(() => {}))
  F.native.check = stuck
  await F.returnToFront()
  expect(stuck).toHaveBeenCalledTimes(1)
  await act(async () => {
    jest.advanceTimersByTime(GIVE_UP_MS)
  })
  const later = jest.fn(async () => F.FOUND_NOTHING)
  F.native.check = later
  await F.returnToFront()
  await F.returnToFront()
  expect(later).not.toHaveBeenCalled()
})

test('4: a launch roll back whose confirmation failed offline is asked about again at the next return, and shows', async () => {
  await render(<ShellUiUpdateBanner />)
  // Native stored the launch's roll back; the app's confirmation finds no network.
  F.native.check = async () => {
    throw new Error('Network request failed')
  }
  await emit({ isStartupProcedureRunning: false, isUpdateAvailable: true, rollback })
  await act(async () => {})
  expect(card()).toBeNull()
  // A minute later the phone is back online and the app comes back to the front: the confirmation is asked again.
  const check = jest.fn(async () => F.FOUND_ROLLBACK)
  F.native.check = check
  F.native.fetch = async () => F.STORED_ROLLBACK
  await F.returnSoon()
  expect(check).toHaveBeenCalledTimes(1)
  expect(card()).toBeTruthy()
  // Once answered, a quick return asks nothing more.
  await F.returnSoon()
  expect(check).toHaveBeenCalledTimes(1)
})

test('2: a release bundle stops without a usable https backend address; a development bundle does not', () => {
  const prod = (u?: string) => releaseApiUrlProblem({ EXPO_PUBLIC_API_URL: u, NODE_ENV: 'production' })
  expect(prod(undefined)).toMatch(/empty/)
  expect(prod('   ')).toMatch(/empty/)
  expect(prod('not a url')).toMatch(/not a web address/)
  expect(prod('http://backend.example.com')).toMatch(/https/)
  expect(prod('https://user:pw@backend.example.com')).toMatch(/https/)
  expect(prod('https://backend.example.com?x=1')).toMatch(/query/)
  expect(prod('https://backend.example.com')).toBeNull()
  expect(prod('https://backend.example.com/')).toBeNull()
  expect(releaseApiUrlProblem({ NODE_ENV: 'development' })).toBeNull()
})
