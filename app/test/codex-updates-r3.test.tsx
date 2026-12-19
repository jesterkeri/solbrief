/// <reference types="jest" />
// Regression tests for Codex's in-app updates review, round 3 (findings 1 to 4). The REAL expo-updates JS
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
test('1: a release bundle stops when Expo would leave the backend address out of it', () => {
  const prod = (extra: Record<string, string>) =>
    releaseApiUrlProblem({ EXPO_PUBLIC_API_URL: 'https://backend.example.com', NODE_ENV: 'production', ...extra })
  for (const on of ['1', 'true', 'TRUE', ' yes '])
    expect(prod({ EXPO_NO_CLIENT_ENV_VARS: on })).toMatch(/EXPO_NO_CLIENT_ENV_VARS/)
  for (const off of ['', '0', 'false']) expect(prod({ EXPO_NO_CLIENT_ENV_VARS: off })).toBeNull()
  expect(prod({})).toBeNull()
})

test("2: the Worker's /brief link, or any path, is not the backend's address", () => {
  const prod = (u: string) => releaseApiUrlProblem({ EXPO_PUBLIC_API_URL: u, NODE_ENV: 'production' })
  expect(prod('https://backend.example.com/brief')).toMatch(/no path: "https:\/\/backend.example.com"/)
  expect(prod('https://backend.example.com/brief/')).toMatch(/no path/)
  expect(prod('https://backend.example.com/api')).toMatch(/no path/)
  expect(prod('https://backend.example.com')).toBeNull()
  expect(prod('https://backend.example.com/')).toBeNull()
})

test('3: after Later, a version stored under changed filters, which Android may start instead, brings the card back', async () => {
  await render(<ShellUiUpdateBanner />)
  await emit({ isStartupProcedureRunning: false })
  // u6 stored under the server's filter A; the person puts it off.
  await store(u6)
  await fireEvent.press(screen.getByText('Later'))
  expect(card()).toBeNull()
  // The server's filter B now allows u5 and excludes u6, so Android starts u5 next. The app cannot read the filters.
  await store(u5, { downloadedManifest: u6, isUpdatePending: true })
  expect(card()).toBeTruthy()
})

test('4: a return while the launch roll back confirmation is still out keeps the retry for after it fails', async () => {
  await render(<ShellUiUpdateBanner />)
  let fail: (e: Error) => void = () => {}
  const held = jest.fn(
    () =>
      new Promise((_, reject) => {
        fail = reject
      }),
  )
  F.native.check = held
  // Native stored the launch's roll back; the app's confirmation goes out and waits.
  await emit({ isStartupProcedureRunning: false, isUpdateAvailable: true, rollback })
  await act(async () => {})
  expect(held).toHaveBeenCalledTimes(1)
  // The person switches out to reconnect and comes back while it is still out: nothing new is sent.
  await F.returnSoon()
  expect(held).toHaveBeenCalledTimes(1)
  // Then it fails.
  await act(async () => fail(new Error('Network request failed')))
  // Back online, the next return asks again, and the roll back shows.
  const check = jest.fn(async () => F.FOUND_ROLLBACK)
  F.native.check = check
  F.native.fetch = async () => F.STORED_ROLLBACK
  await F.returnSoon()
  expect(check).toHaveBeenCalledTimes(1)
  expect(card()).toBeTruthy()
  // Used up: a quick return after that asks nothing more.
  F.native.check = jest.fn(async () => F.FOUND_ROLLBACK)
  await F.returnSoon()
  expect(F.native.check).not.toHaveBeenCalled()
})
