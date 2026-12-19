/// <reference types="jest" />
// Adversary, updates round 1. Same harness as app-update.test.tsx.
// Spec: the app checks again whenever it comes back to the front, at most once every 30 minutes, and a new version
// reaches the phone. Two ways it does not: the wall clock moved backwards (Date.now() - lastCheck stays negative, so
// no check until the clock catches up), and a rollback directive (checkForUpdateAsync reports isAvailable false with
// isRollBackToEmbedded true, so nothing is downloaded).
import { act, render } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockUpdates = {
  checkForUpdateAsync: jest.fn(async (): Promise<Record<string, unknown>> => ({ isAvailable: false })),
  fetchUpdateAsync: jest.fn(async () => ({ isNew: true })),
}
// A release build's native constants: jest-expo's stand-in reports a development client (Codex updates r1, 9).
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: () => mockUpdates.checkForUpdateAsync(),
  fetchUpdateAsync: () => mockUpdates.fetchUpdateAsync(),
  reloadAsync: async () => undefined,
  useUpdates: () => ({ isUpdatePending: false }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { CHECK_EVERY_MS } = require('@/features/shell/data-access/use-app-update')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

let onChange: ((s: AppStateStatus) => void) | null
let now: number
let real: number
beforeEach(() => {
  mockUpdates.checkForUpdateAsync.mockReset().mockResolvedValue({ isAvailable: false })
  mockUpdates.fetchUpdateAsync.mockReset().mockResolvedValue({ isNew: true })
  onChange = null
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    onChange = h as (s: AppStateStatus) => void
    return { remove: () => (onChange = null) } as ReturnType<typeof AppState.addEventListener>
  })
  now = Date.parse('2026-12-19T00:00:00Z')
  jest.spyOn(Date, 'now').mockImplementation(() => now)
  // The phone's steady clock, which a change of the wall clock does not move (Codex updates r1, 7).
  real = 0
  jest.spyOn(performance, 'now').mockImplementation(() => real)
})
afterEach(() => jest.restoreAllMocks())

const backToApp = async () => {
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
}

test('after the clock is set back a day, the app still checks once 30 real minutes have passed', async () => {
  await render(<ShellUiUpdateBanner />)
  // 31 minutes in, a check runs (so lastCheck is stamped with the pre-jump clock).
  now += CHECK_EVERY_MS + 60_000
  real += CHECK_EVERY_MS + 60_000
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
  // The clock then jumps back a day (manual change, or a bad network time), and 31 real minutes go by.
  now -= 24 * 60 * 60_000
  now += CHECK_EVERY_MS + 60_000
  real += CHECK_EVERY_MS + 60_000
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(2)
})

test('a rollback directive is downloaded, not ignored', async () => {
  mockUpdates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false, isRollBackToEmbedded: true })
  await render(<ShellUiUpdateBanner />)
  now += CHECK_EVERY_MS
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
  expect(mockUpdates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
})
