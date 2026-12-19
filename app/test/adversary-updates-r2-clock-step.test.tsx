/// <reference types="jest" />
// Adversary, updates round 2. Same harness as app-update.test.tsx.
// Spec: "at most once every 30 minutes". use-app-update.ts treats a negative time since the last check as due, so a
// clock that steps back a few seconds (a network time sync) right after a check makes the next return to the app
// ask the update server again, seconds after the last check, however small the step.
import { act, render } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockUpdates = { checkForUpdateAsync: jest.fn(async () => ({ isAvailable: false })) }
// A release build's native constants: jest-expo's stand-in reports a development client (Codex updates r1, 9).
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: () => mockUpdates.checkForUpdateAsync(),
  fetchUpdateAsync: async () => ({ isNew: false }),
  reloadAsync: async () => undefined,
  useUpdates: () => ({ isUpdatePending: false }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { CHECK_EVERY_MS } = require('@/features/shell/data-access/use-app-update')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

let onChange: ((s: AppStateStatus) => void) | null
let now: number
beforeEach(() => {
  mockUpdates.checkForUpdateAsync.mockReset().mockResolvedValue({ isAvailable: false })
  onChange = null
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    onChange = h as (s: AppStateStatus) => void
    return { remove: () => (onChange = null) } as ReturnType<typeof AppState.addEventListener>
  })
  now = Date.parse('2026-12-19T00:00:00Z')
  jest.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => jest.restoreAllMocks())

const backToApp = async () => {
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
}

test('a clock that steps back 10 seconds after a check does not allow another check 5 real seconds later', async () => {
  await render(<ShellUiUpdateBanner />)
  now += CHECK_EVERY_MS + 1000
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
  // Time sync steps the clock back 10 s; the person leaves and returns 5 real seconds after the check.
  now -= 10_000
  now += 5_000
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
})
