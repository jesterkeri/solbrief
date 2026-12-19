/// <reference types="jest" />
// Adversary, updates round 14. Spec: "A failed check or download ... never crashes the app, shows an error, blocks the
// screen, or silences later checks", and the app's own tests must let the CI job end. useAppUpdate starts a
// GIVE_UP_MS (2 minutes) timer for every foreground check and a RESTART_GIVE_UP_MS (15 seconds) timer for every
// Restart now. Neither is cleared when the card unmounts (the effect cleanup only removes the AppState listener), and
// the restart timer is not cleared when reloadAsync resolves either. A timer left behind keeps a Node process alive:
// `npx jest --runInBand` (the CI command, .github/workflows/ci.yml) prints "Jest did not exit one second after the test
// run has completed" and waits for the last of them.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockUpdates = {
  checkForUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(),
}
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: () => mockUpdates.checkForUpdateAsync(),
  fetchUpdateAsync: async () => ({ isNew: false }),
  reloadAsync: () => mockUpdates.reloadAsync(),
  updateId: 'u1',
  useUpdates: () => ({ downloadedUpdate: { type: 'new', updateId: 'u2' }, isUpdatePending: true }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { CHECK_EVERY_MS, GIVE_UP_MS, RESTART_GIVE_UP_MS } = require('@/features/shell/data-access/use-app-update')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

// The hook's own timers: the ones set with its two give-up delays, and whether each was cleared. Other timers (React
// Native's, the animations') are none of the hook's business, so they are not counted.
let hookTimers: unknown[]
let cleared: Set<unknown>
const pending = () => hookTimers.filter((id) => !cleared.has(id))

let onChange: ((s: AppStateStatus) => void) | null
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-12-19T00:00:00Z') })
  hookTimers = []
  cleared = new Set()
  const set = global.setTimeout
  const clear = global.clearTimeout
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
    const id = set(fn, ms, ...rest)
    if (ms === GIVE_UP_MS || ms === RESTART_GIVE_UP_MS) hookTimers.push(id)
    return id
  }) as unknown as typeof setTimeout)
  jest.spyOn(global, 'clearTimeout').mockImplementation(((id: never) => {
    cleared.add(id)
    return clear(id)
  }) as unknown as typeof clearTimeout)
  onChange = null
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    onChange = h as (s: AppStateStatus) => void
    return { remove: () => (onChange = null) } as ReturnType<typeof AppState.addEventListener>
  })
})
afterEach(() => {
  jest.clearAllTimers()
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('a check that never answers leaves no timer behind once the card is gone', async () => {
  mockUpdates.checkForUpdateAsync.mockReturnValue(new Promise(() => {}))
  const view = await render(<ShellUiUpdateBanner />)
  await act(async () => {
    jest.advanceTimersByTime(CHECK_EVERY_MS + 1000)
  })
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
  // The check's give-up timer is gone: the hook waits for the call itself (adversary updates r17), so none is set.
  expect(hookTimers).toHaveLength(0)
  await view.unmount()
  expect(pending()).toHaveLength(0)
})

test('Restart now leaves no timer behind once the reload has been accepted and the card is gone', async () => {
  mockUpdates.reloadAsync.mockResolvedValue(undefined)
  const view = await render(<ShellUiUpdateBanner />)
  await fireEvent.press(screen.getByText('Restart now'))
  expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1)
  expect(hookTimers).toHaveLength(1)
  await view.unmount()
  expect(pending()).toHaveLength(0)
})
