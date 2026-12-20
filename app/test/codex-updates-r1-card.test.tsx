/// <reference types="jest" />
// Regression tests for Codex's in-app updates review, round 1 (findings 4, 7 and 11): a restart that never comes, a
// wall clock set back and forth, and the last lines of a screen under the card.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { useMemo, useState } from 'react'
import { AppState, type AppStateStatus, StyleSheet, Text } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockUpdates = {
  check: jest.fn(async () => ({ isAvailable: false })),
  pending: true,
  reload: jest.fn(() => new Promise<void>(() => {})),
}
// A release build's native constants: jest-expo's stand-in reports a development client (Codex updates r1, 9).
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  checkForUpdateAsync: () => mockUpdates.check(),
  fetchUpdateAsync: async () => ({ isNew: false }),
  isEnabled: true,
  reloadAsync: () => mockUpdates.reload(),
  useUpdates: () => ({
    downloadedUpdate: mockUpdates.pending ? { type: 'new', updateId: 'u2' } : undefined,
    isUpdatePending: mockUpdates.pending,
  }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { CHECK_EVERY_MS, RESTART_GIVE_UP_MS } = require('@/features/shell/data-access/use-app-update')
const { UpdateCardSpace } = require('@/features/shell/data-access/use-update-card-space')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')
const { NAV_SPACE, Screen } = require('@/features/brief/ui/brief-ui')

let onChange: ((s: AppStateStatus) => void) | null
let wall: number
let steady: number
beforeEach(() => {
  mockUpdates.pending = true
  mockUpdates.check.mockClear()
  mockUpdates.reload.mockReset().mockImplementation(() => new Promise<void>(() => {}))
  onChange = null
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    onChange = h as (s: AppStateStatus) => void
    return { remove: () => (onChange = null) } as ReturnType<typeof AppState.addEventListener>
  })
  wall = Date.parse('2026-12-19T00:00:00Z')
  steady = 0
  jest.spyOn(Date, 'now').mockImplementation(() => wall)
  jest.spyOn(performance, 'now').mockImplementation(() => steady)
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})
const backToApp = async () => {
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
}

test('4: a restart that never comes ends with the card saying to start the app again', async () => {
  jest.useFakeTimers({ doNotFake: ['Date', 'performance', 'nextTick', 'queueMicrotask', 'setImmediate'] })
  await render(<ShellUiUpdateBanner />)
  await fireEvent.press(screen.getByText('Restart now'))
  expect(mockUpdates.reload).toHaveBeenCalledTimes(1)
  await act(async () => {
    jest.advanceTimersByTime(RESTART_GIVE_UP_MS)
  })
  expect(screen.getByText(/The restart did not work\. Close Sol Brief and open it again/)).toBeTruthy()
  expect(screen.queryByText('Restart now')).toBeNull()
})

test('7: setting the clock ahead and back again does not keep making checks due', async () => {
  mockUpdates.pending = false
  await render(<ShellUiUpdateBanner />)
  // A due check, 31 real minutes in.
  wall += CHECK_EVERY_MS + 60_000
  steady += CHECK_EVERY_MS + 60_000
  await backToApp()
  expect(mockUpdates.check).toHaveBeenCalledTimes(1)
  // The clock is set an hour ahead, seconds later: a long sleep looks the same, so this one may check.
  wall += 60 * 60_000
  steady += 5_000
  await backToApp()
  const afterAhead = mockUpdates.check.mock.calls.length
  // Corrected an hour back, seconds later: not due.
  wall -= 60 * 60_000
  steady += 5_000
  await backToApp()
  // And ahead again, seconds later: not due either.
  wall += 60 * 60_000
  steady += 5_000
  await backToApp()
  expect(mockUpdates.check).toHaveBeenCalledTimes(afterAhead)
  expect(afterAhead).toBeLessThanOrEqual(2)
})

function Shell() {
  const [space, setSpace] = useState(0)
  const value = useMemo(() => ({ setSpace, space }), [space])
  return (
    <UpdateCardSpace.Provider value={value}>
      <Screen testID="screen">
        <Text>Footer</Text>
      </Screen>
      <ShellUiUpdateBanner />
    </UpdateCardSpace.Provider>
  )
}
const bottomPadding = () =>
  StyleSheet.flatten(screen.getByTestId('screen').props.contentContainerStyle).paddingBottom as number

test('11: a screen leaves room at the end of its scroll for the card while it shows', async () => {
  await render(<Shell />)
  const cardView = screen.getByTestId('update-card')
  await act(async () => {
    fireEvent(cardView, 'layout', { nativeEvent: { layout: { height: 200, width: 360, x: 16, y: 0 } } })
  })
  // The card's top: its distance from the bottom plus its height.
  expect(bottomPadding()).toBeGreaterThanOrEqual(10 + 96 + 200)
  await fireEvent.press(screen.getByText('Later'))
  expect(bottomPadding()).toBe(NAV_SPACE)
})
