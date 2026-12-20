/// <reference types="jest" />
// In-app updates (EAS Update): the restart card shows once a new version has downloaded, Restart applies it, Later
// hides it; coming back to the app checks again at most every 30 minutes; nothing runs where updates are off.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockUpdates = {
  checkForUpdateAsync: jest.fn(async () => ({ isAvailable: false })),
  fetchUpdateAsync: jest.fn(async () => ({ isNew: true })),
  isEnabled: true,
  pending: false,
  updateId: 'u1',
  reloadAsync: jest.fn(async () => undefined),
}
// A release build's native constants: jest-expo's stand-in reports a development client (Codex updates r1, 9).
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  get isEnabled() {
    return mockUpdates.isEnabled
  },
  checkForUpdateAsync: () => mockUpdates.checkForUpdateAsync(),
  fetchUpdateAsync: () => mockUpdates.fetchUpdateAsync(),
  reloadAsync: () => mockUpdates.reloadAsync(),
  useUpdates: () => ({
    downloadedUpdate: mockUpdates.pending ? { updateId: mockUpdates.updateId } : undefined,
    isUpdatePending: mockUpdates.pending,
  }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { CHECK_EVERY_MS } = require('@/features/shell/data-access/use-app-update')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

let onChange: ((s: AppStateStatus) => void) | null
let now: number
beforeEach(() => {
  mockUpdates.isEnabled = true
  mockUpdates.pending = false
  mockUpdates.updateId = 'u1'
  mockUpdates.checkForUpdateAsync.mockReset().mockResolvedValue({ isAvailable: false })
  mockUpdates.fetchUpdateAsync.mockReset().mockResolvedValue({ isNew: true })
  mockUpdates.reloadAsync.mockReset().mockResolvedValue(undefined)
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

test('nothing shows while no new version has downloaded', async () => {
  await render(<ShellUiUpdateBanner />)
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
})

test('a downloaded version offers a restart that applies it', async () => {
  mockUpdates.pending = true
  await render(<ShellUiUpdateBanner />)
  expect(screen.getByText('A new version of Sol Brief is ready')).toBeTruthy()
  await fireEvent.press(screen.getByText('Restart now'))
  expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1)
})

test('Later hides the card (the next launch applies the update anyway)', async () => {
  mockUpdates.pending = true
  await render(<ShellUiUpdateBanner />)
  await fireEvent.press(screen.getByText('Later'))
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
  expect(mockUpdates.reloadAsync).not.toHaveBeenCalled()
})

// Overruled by Codex updates r1, 4: this test said the button came back after a failed restart. Native may never answer
// a second reload after a failed one (RelaunchProcedure returns before it completes its queue item), so a second press
// would leave the button busy for good. The card now says to start the app again, which applies the update.
test('a failed restart says to start the app again and does not offer the button twice', async () => {
  mockUpdates.pending = true
  mockUpdates.reloadAsync.mockRejectedValue(new Error('reload failed'))
  await render(<ShellUiUpdateBanner />)
  await fireEvent.press(screen.getByText('Restart now'))
  expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1)
  expect(screen.getByText(/The restart did not work\. Close Sol Brief and open it again/)).toBeTruthy()
  expect(screen.queryByText('Restart now')).toBeNull()
  expect(screen.getByText('Later')).toBeTruthy()
})

test('where updates are off (development, Expo Go), nothing shows and nothing is checked', async () => {
  mockUpdates.isEnabled = false
  mockUpdates.pending = true
  await render(<ShellUiUpdateBanner />)
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
  expect(onChange).toBeNull()
})

test('coming back to the app checks again only after 30 minutes, and downloads what it finds', async () => {
  mockUpdates.checkForUpdateAsync.mockResolvedValue({ isAvailable: true })
  await render(<ShellUiUpdateBanner />)
  now += CHECK_EVERY_MS - 1000
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).not.toHaveBeenCalled()
  now += 2000
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
  expect(mockUpdates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
  // Straight after a check, coming back again does not ask again.
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
})

test('a check that finds nothing downloads nothing, and a failed check is quiet and tried again later', async () => {
  await render(<ShellUiUpdateBanner />)
  now += CHECK_EVERY_MS
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
  expect(mockUpdates.fetchUpdateAsync).not.toHaveBeenCalled()
  mockUpdates.checkForUpdateAsync.mockRejectedValue(new Error('offline'))
  now += CHECK_EVERY_MS
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(2)
  now += CHECK_EVERY_MS
  await backToApp()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(3)
})

test('after Later, a newer version downloaded in the same session shows the card again', async () => {
  mockUpdates.pending = true
  const view = await render(<ShellUiUpdateBanner />)
  await fireEvent.press(screen.getByText('Later'))
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
  mockUpdates.updateId = 'u2'
  await view.rerender(<ShellUiUpdateBanner />)
  expect(screen.getByText('A new version of Sol Brief is ready')).toBeTruthy()
})
